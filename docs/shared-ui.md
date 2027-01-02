# Shared UI building blocks

Map sections and dev pages build their sidebars, dialogs and popups from the
pieces below. Reach for these before hand-rolling markup; when a page needs
something they cannot express, add an opt-in prop here rather than copying
the markup, so every page that adopts it later gets the same behaviour.

Application imports remain in `src/components/ui/` unless noted. Shared
implementations now live in `packages/geo-toolkit/src/ui`, `map` and `workspace`;
the application paths provide compatibility exports and PG Maps integrations.
Add generic behavior in the package and host-specific behavior in the adapter.
See [toolkit extraction](toolkit-extraction.md) for ownership and checks.
See [interface motion](interface-motion.md) for interruptible sheets/cards,
desktop panel lifecycles, selection framing, reduced motion, and dialog close
callback timing.

## Design tokens

Token **names** live in the toolkit's `src/tailwind-theme.mjs`; both Tailwind builds
(the toolkit's and `tailwind.config.js`) extend it, so a class means the same inside
and outside a map workspace. Token **values** live in `src/index.css`. Its rules also
name `.geo-toolkit` with the toolkit stylesheet's own selectors and load after it, so
one edit there reaches every page and every workspace. `src/designTokens.test.ts`
fails if the toolkit gains a token the app does not set, in either theme.

Open **Appearance** in the site navigation or **Branding → Interface theme** in
the road workspace. Start with a preset or edit either palette and the shared
corner radius. The component preview updates while you edit. **Apply theme**
saves the theme in this browser and updates shared controls across pages,
including dialogs and map toolbars. **Export CSS** copies the configured
shadcn-style variables for light and dark mode. A custom primary colour takes
precedence over the workspace's Brandkit primary. Reset the field to use the
brand colour or built-in theme. Map symbols and reports have their own settings.

For just one tool, open **Switch workspace → Workspace theme** and load a
[theme page link](workspace-interfaces.md#load-a-theme-from-a-page-link). The kit
applies the colours to a local scope around its layouts and portals. Arcer's
[desktop design](workspace-interfaces.md#how-arcer-maps-to-pgmaps) also maps the ribbon,
docked views, controls and tables to the ArcGIS Pro interface.
Use **Use site theme** to remove that override. The site navigation and other tools
continue to use Appearance.

- **Surfaces.** The page is `background`; a card on it (`bg-card`: a plain `insetBox`, a
  stat tile, a list of rows in a sidebar) is one step up, 9% against the page's 3.9% in the
  dark theme, which are shadcn's values, and white on white in the light theme, where the
  border does the work. A menu, tooltip or dialog is `popover`, the same raised step, and
  the theme's card colour when Appearance sets a card but no popover. A dialog needs no class for this:
  `src/index.css` sets `--background` to the popover colour on `.geo-motion-dialog-content`,
  so `bg-background` fields, headers and tables inside any `Dialog`, `DialogShell` or
  `PanelDialog` sit on the raised tone. Never give a dialog its own surface colour. A docked
  panel that should read apart from the page (the road designer's sidebar) takes the same
  layers with the `raised-surface` class and `bg-background`. The dark
  `border` (18%) and `input` (22.7%) are shadcn's 10% and 15% white edges as solid colours,
  chosen so a box outline stays visible on the raised surface. Two more steps exist only
  inside a dialog: `--raised` for a box (`bg-card` is rebound to it there, so a plain
  `insetBox` climbs with its surface) and `--raised-muted` for tracks, tabs and hovers on it, bound to `muted`,
  `secondary` and `accent` unless the theme sets those. Dark climbs 3.9 → 9 → 13 → 17%; light
  uses a faint 98% well. A field inside a card keeps `bg-background`, so it reads as a well. For an Appearance theme `interfaceTheme.ts` derives both from the
  theme's popover or card colour, in its hue.
- **Surfaces under an Appearance theme.** A theme may give the page its own colour while
  cards stay white, and then a `bg-background` field on a card showed the page colour as a
  tinted patch. While a theme sets any colour, `interfaceTheme.ts` puts `data-interface-theme`
  on `<html>` (the Appearance preview sets it on itself), and `src/index.css` rebinds
  `--background` inside `bg-card` and `bg-popover` to that surface, as a dialog does. A
  map's side panel is a card as well: `MapSectionLayout`'s sidebar wrapper and its fold tab
  rebind `--background` the same way, because the shell and its sections paint
  `bg-background`, and under a page colour the whole panel took that tint (73–92% of it, with
  no white left). The rest of a map's chrome rebinds it too, so it is white beside a white
  sidebar: a right-hand sidebar, the legend, the timeline, the phone's sheets, and anything
  marked `data-map-chrome` (the table pane and toggle, status bar, scale bar, loading pill,
  `MapOverlay`), and everything the toolkit's `Map` draws over itself (`.geo-map-chrome`: its
  zoom and basemap controls and a page's own buttons placed on the map). A page's own floating
  panel or toolbar on a map takes `data-map-chrome`.
  The page colour stays on the navigation, index pages and the map surround.
  A bordered panel on a page (a Projects pane, a Home tile) is `bg-card`, never
  `bg-background`, or it disappears into a themed page. A
  selected card tinted with fixed palette classes for the built-in theme marks itself
  `data-selected-card`; under a theme it takes `accent` with a `primary` edge. The built-in
  theme never has the attribute, so it looks as before. A theme's `muted` colour leaves
  `muted-foreground` (the hint-text grey) at its default rather than deriving black or white.
  On a grey track (`bg-secondary`, `bg-muted`: a tab list, a segmented control) the hint grey
  is one step darker (`--muted-foreground-on-track`, 40% in the light theme), because 45.1%
  reads 4.35:1 there, under WCAG's 4.5:1 for 11–12 px text.
  The toolkit's UI-state tokens follow a theme too: `selected`, `selected-border`,
  `selected-focus` and `selected-alpha` (a `ResultRow` with the default `accent="theme"`),
  `link` and `link-hover` (`TextButton tone="accent"`) and `map-surround`
  (`MapSectionLayout`). `src/index.css` defaults them to the sky and slate they replaced, and
  `interfaceTheme.ts` derives them from the theme's highlight, primary and page colours.
- **Palette classes under an Appearance theme.** Pages write their accents and greys as fixed
  Tailwind classes, a different family per page: sky on Food Safety and Air Quality, cyan in
  the labs and Explorer, blue on BC Assessment, teal on Transit and Acknowledgement, slate and
  gray for text and hovers. Those families are variable-driven (`themeablePalette` in the
  toolkit's `tailwind-theme.mjs`): each shade reads `--palette-tint-<shade>` (sky, blue, cyan,
  teal, indigo) or `--palette-neutral-<shade>` (slate, gray, zinc, neutral, stone) and falls
  back to Tailwind's own value. Without a theme nothing sets the variables, so every class is
  the colour it always was. Under a theme `interfaceTheme.ts` fills two ramps: the tint from
  the primary (its fill shades from the highlight), the greys in the hue of the theme's
  surfaces. Each shade keeps the luminance of the sky or slate shade it replaces, so text
  that read on a fill still reads. So a page follows a theme with no change to its classes,
  a named `accent` on a `ResultRow`, `ToggleRow` or badge included. Three cases need a word
  from the page:
  - **A blue family used as data** (a violation category's badge, a metric group's dot, a
    transit stop's kind, an A/B series, a home tile's own colour, a map marker a legend or
    sentence names): add the `fixed-palette` class to the element or an ancestor, and the
    tint classes inside keep Tailwind's colours. Greys still follow the theme there.
  - **A page whose accent is green, amber or emerald** (Parks, Census, the LiDAR lists and
    tool library, the drought-risk and block-sheet tool pages): those families are status and
    category colours everywhere else, so they follow a theme only inside an element with
    `theme-tint-green`, `theme-tint-amber` or `theme-tint-emerald`, which the page puts on its
    sidebar, or on a scrolling tool page on its `ToolPageHeader` or page body. Add a family to `pageAccentPalette` and `src/index.css` before using another.
  - **Colours not written as classes** (MapLibre paint, chart series, legend swatches set by
    `style`) never follow a theme: map symbols and reports have their own settings. The one
    exception is the selected feature's highlight: `MapCircleLayer`, `MapFillLayer`,
    `MapLineLayer` and the PMTiles fill layer take it from `useSelectionColor`
    (`selection-color.ts` in the toolkit), which reads the tint ramp and repaints when the
    theme or colour mode changes, so the outline on the map matches the selected row. A layer
    that passes its own `selectionColor` keeps it.

  New code can still use `text-link`, `bg-selected` and `ring-selected-focus` directly; the
  ramps exist so the pages already written, and a page with its own accent, follow a theme.
  A status family (red, orange, yellow, violet, rose, emerald) must never be added to
  `themeablePalette`.

- **Corners.** `--radius` (0.5rem) drives every step: `rounded-sm`/`rounded` 4 px,
  `rounded-md` 6, `rounded-lg` 8, `rounded-xl` 12, `rounded-2xl` 16. Pick by role:
  `rounded-sm` for small marks (swatches, tags, map labels), `rounded-md` for controls
  and bordered boxes, `rounded-lg` for cards, popovers and floating panels,
  `rounded-full` for pills and dots, `rounded-2xl` for dialogs and sheets. Plain CSS uses
  `calc(var(--radius) ± n)`, never a pixel value.
- **Map chrome.** Everything drawn on a map takes one of the two surfaces in
  `MAP_CHROME_SURFACE` (`map-overlay.ts`): `control` (6 px, small shadow) for the zoom buttons,
  the scale, the status bar and chips, `panel` (8 px, medium shadow) for the legend and the
  timeline. The controls, scale, status bar, attribution, legend and timeline all sit 0.5rem from
  the map's edge. MapLibre's compact attribution gets the `control` corners, border and inset in
  `index.css`. Never restyle one of these on a page.
- **Status colours.** `warning`, `danger`, `success` and `info`: `text-warning` for text
  and icons on the page; `border-warning-border bg-warning-surface text-warning-foreground`
  for a tinted box. They carry their own dark values, so never pair them with `dark:`.
  `destructive` stays the fill of a destructive button. Category colours (a layer's or a
  feature's identity, legend swatches) are not status and stay in their palettes, such as
  `planLegendModel.ts`.
- **Type.** `text-3xs` (10 px), `text-2xs` (11 px), `text-xs`, `text-sm`; no `text-[Npx]`.
  A fixed-size SVG that needs smaller text uses its `fontSize` attribute.
- **Control heights.** Use `Button size="sm"` (36 px) for map actions, `field` (32 px)
  beside a dense form field, `xs` (28 px) in dense tool panels and `2xs` (24 px) inside
  a row. The matching square sizes are `icon-sm`, `icon-field`, `icon-xs` and `icon-2xs`.
  Larger actions use `default` and `icon` (40 px) or `lg` and `icon-lg` (44 px).
  A field in a row with `sm` buttons takes `FORM_ROW_INPUT_CLASS` (36 px): `FORM_INPUT_CLASS`
  alone follows its text, 34 px on a desktop and 38 px on a phone.
  Pick one size for a row, including `FileButton`, `SaveAsButton` and the `buttonSize`
  of a `ToolbarPopover` or table trigger. Use `iconButtonSize[size]` when a control
  switches between a caption and an icon. On `Button`, `touchSize="sm"`, `"default"`
  or `"lg"` raises the minimum target to 36, 40 or 44 px on touch screens. Keep
  fixed `h-*` and `size-*` overrides off the button. Give the main action the primary
  variant and secondary actions `outline`. Use `Button asChild` around a navigation link.
- **Adaptive action rows.** `ResponsiveToolbar` (`responsive-toolbar.tsx`) measures the
  available pane and the full labels. Set `iconOrder` to allow a label to collapse and
  `menuOrder` to allow an action to move to More. Both use the same order, lowest
  number first. Omit `menuOrder` to pin an action, as for Download results in
  `PropertyWorkspace`. Items in More retain their original reading order. Put counts
  and feedback in `status` so they can wrap separately. Use `to` for a destination
  so the menu also renders a link. Use `iconOnly` for a permanent square and `pressed`
  for a toggle. An action with its own `items` stays on the row. The parent supplies
  the horizontal padding and gives the measured row a definite width or `min-w-0 flex-1`.
  Use `pgmaps-toolbar-inset` on that parent to share the site header's 12 px mobile
  and 16 px desktop edges plus safe-area padding. Below the floating phone header,
  `pt-[var(--pgmaps-toolbar-top)]` clears the bar on scrolling pages. Embedded panes
  use their own top clearance. Keep form fields and segmented choices outside More.
  A one-line workspace header reserves its last square for More and keeps tools in
  `phoneHeaderTools` order for as many squares as the measured space allows.
- **Bordered groups.** `insetBox({ padding, tone })` (`inset-box.tsx`) on any element, or
  `<InsetBox>`: one radius and padding scale for a fieldset, details block, figure or
  bordered list inside a section. Notes and warnings use `InlineAlert`. `hoverRows` highlights
  the row under the pointer in a `padding: 'none'` list a reader acts on (`li` and `div` rows
  and `CollapsibleSection` headers); leave it off for rows that only read.

The forestry tools (`/dev/forestry/*` and `src/components/interfaces`) enforce these with a
lint rule (`designTokenSelectors` in `eslint.config.js`): no plain `rounded`, arbitrary
radius, pixel font size or palette status text in a className or `cn` call. Other pages
can join by adding their folders to its `files` list once swept.

## Sidebars

Basemap appearance: `buildBasemapStyle` (`map-styles.ts`) recolors a supplied
Carto/OpenMapTiles style using explicit colors and visibility flags. It preserves
tile sources, filters and zoom constraints; fetching and named host presets stay
with the application. `/dev/design` and `/dev/water-temperature` share it.

| Need                                                     | Use                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sidebar frame (header, dataset info, scroll port)        | `MapSidebarShell` (`map-panels.tsx`). `icon` for an icon tile; `hideTitleOnMobile` when the mobile top bar already names the section.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Tighter sidebar                                          | `MapSidebarShell density="compact"` tightens every `SidebarSection` inside it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Head of a scrolling tool page                            | `ToolPageHeader` (`tool-page-header.tsx`): `back`, `eyebrow`, `eyebrowIcon`, `title`, `description`, `aside`. Its `back` is an arrow left of the heading, never a line of text above it: `PageBackLink` (`src/components/dev/PageBackLink.tsx`), `DevLibraryBackLink` for `/dev`, `ForestryBackLink` for the forestry hub. The same arrow goes in a sidebar's header.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Local files                                              | `FileDropField` (`file-drop-field.ts`): `Add files`, optional `folderLabel`, and drag and drop, including dropped folders. `multiple={false}` for an import that reads one file (a drop still hands over every file; take the first). `filesFromInput` and `filesFromDrop` (`picked-files.ts`) are the DOM-only helpers, with no React. For an import button in a toolbar or panel, `FileButton` (`file-button.ts`): a `Button` over a hidden input named by `label`; `onFiles` gets `File[]`, and the input clears so the same file can be picked again. The LiDAR inventory toolbar is the reference. A folder of GIS files (an ArcGIS Pro export: `.shp`, `.shx`, `.dbf`, `.prj`, `.sbn`, `.sbx`, `.shp.xml`, lock files) is read with `readGeoFiles` (`src/lib/geoFileImport.ts`): loose shapefile parts joined into layers by `groupShapefileParts` (`src/lib/shapefileParts.ts`), ArcGIS's extras passed over and named, other files handed back; blocks are named by `blockNames` (`src/lib/featureNames.ts`). Never a page's own sidecar matching. |
| A titled block inside it                                 | `SidebarSection` (`title`, `icon`, `actions`; `headingLevel={3}` when nested under another heading; `variant="subsection"` for a block inside a step: a hairline above, none below, heading level 3)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| A dense tool sidebar's sections                          | `ToolSection` (`tool-section.tsx`, app-level): a flat section with `title`, its explanation as `help` behind an (i), `actions` on the heading row, and `summary` to fold it to one row of live values (`toggleProps` for test hooks). `ToolDisclosure` is a fold inside one: a hairline above, label aligned with the section, no card, and its own `help` behind an (i) instead of a paragraph inside it. Every fold's header row highlights under the pointer. The forestry road designer (`RoadSection` wraps it) and visual-quality sidebars use them; don't nest a `ToolSection` in another.                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Numbered steps of a procedure                            | `StepSection` (`step-section.tsx`): `step`, `title`, `status` (`done` / `current` / `todo`), `reference`, one-line `summary`; folds to its header and keeps its content mounted. `collapsible={false}` gives a plain heading for a step already in its own tab panel. `StepMarker` is the numbered/checked circle on its own, for tabs. For a long procedure, show one step at a time: `TabBar` with a `StepMarker` per tab, each step's panel kept mounted and `hidden` when not selected (the forestry visual-quality sidebar is the reference: the tabs at the top of the scroll, `ToolSection`s below).                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Settings people set once (mode, period)                  | `MobileCollapsibleSection` (folds on phones only)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| A disclosure at every width                              | `CollapsibleSection collapseOn="always"` with an optional decorative `icon`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| A fold in a dialog or a panel that is not a tool sidebar | `DisclosureCard` (`disclosure.tsx`): a card that opens, with `title`, a one-line `summary` shown while folded, `help` behind an (i) and `actions`. `DisclosureRow` is the lighter fold inside a card or among a form's fields. Both are `CollapsibleSection`, so the chevron, hover and keyboard are the application's; never a native `<details>`, whose marker is the browser's (the forestry tools' lint rule rejects one; a file the app writes for download may use it). The browser's triangle never shows: `index.css` replaces it with a chevron on the older folds that are still native. A long form or list off a page opens in a dialog instead (`Opens` on the Forestry page).                                                                                                                                                                                                                                                                                                                                                                |
| Comments and drawings on a map, plan or picture          | `NotesToolbar` and `NoteFields` (`src/components/notes/`): Pen, Pin, Line and Area, colours, Undo and Remove, with the note's words beneath. `PictureNotes` draws them on a picture and keeps places as shares of it. The road designer's plan and the campus photo map are the references.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| A removal that cannot be undone                          | `ConfirmRemoveButton` (`confirm-remove.tsx`): a bin (with a caption when given `children`) that opens a small popover with the question, a line on what goes with it (`detail`), and _Keep_ and _Remove_ at one size; only _Remove_ acts. Focus lands on _Keep_; Escape or a press outside keeps. It is the application's `Popover`, so it opens above a dialog. Use it where a dialog would be heavy and a bare button too easy to hit; a removal with an undo needs neither. The own-photo window's _Imported before_ list and _Field records_ are the references (`PhotoStrip.tsx`, `ToolFieldPanel.tsx`).                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Layers switched on and off over a picture or a map       | `LayerList` (`layer-list.tsx`): titled groups of rows (switch, symbol swatch, name, a word on its state, the explanation behind an (i)), each group with its count and a switch for all of it, and an optional _Back to the usual layers_. A layer that cannot be shown says why and stays off. The list knows nothing of what the layers are: hand it groups. The own-photo window is the reference (`PhotoLayersPanel.tsx`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| A map's Layers pane, as a tree                           | `MapLayersPane` (`src/components/map-layers/MapLayersPane.tsx`) over the tree in `LayerTree.tsx`: the task pane titled _Layers_, _Hide all_ over the switches it is handed, and groups that fold, each with one eye (`LayerSwitchGroup`, `BaseMapGroup` with the basemap's _Change_, the gallery's `GalleryLayerGroup`), every row a `MapLayerSwitch` with its eye. A layer read from the network is `alone`: _Hide all_ hides it and only its own eye shows it again. The road designer's Layers (`ReferencePanel.tsx`, which adds the project's layers and roads) and the visual quality plan's are the references; never a page's own tree, and never a floating card beside it.                                                                                                                                                                                                                                                                                                                                                                        |
| Headline numbers                                         | `StatGroup` (`stat-group.tsx`): `variant="inline"` for a row of numbers, `variant="tiles"` with `size="sm"` (dense sidebar grid) or `size="md"` (dialogs). `StatGrid`/`StatTile` are legacy wrappers around it. The PGMaps adapters apply `stat-group.css` to these grids. A row shares tracks for icons, labels, values and notes. Omit an unnecessary note and let the row size itself. `columns` is the most tiles in a row: 3, 4 and 5 step down to 2 by the group's own width, never the window's, so never switch the count on a viewport breakpoint at the call site. Per item, `onToggle` + `pressed` (+ `pressedClassName`) turn a tile into an on/off switch, e.g. highlighting the blocks it counts. `aria-label` names a group of counts that no heading names. `wrapLabel` lets a label wrap rather than truncate in a tile too narrow for it.                                                                                                                                                                                                |
| Many chips that filter a list                            | `ChipRow` (`chip-row.tsx`): one row that scrolls sideways and fades where there is more, with a button that opens it out over as many rows as it takes. The chips are its children.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Pick one of 2–4 views                                    | `SegmentedControl` (`segmented-control.tsx`). `variant="solid"`, per-option `icon`/`activeClassName` for toolbars.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Switch which panel shows                                 | `TabBar` (`tab-bar.tsx`), tablist semantics and arrow keys. Opt-in: `stretch` (tabs share the width without a nested scroll area; long labels truncate), `stacked` (marker above the label, for five or so tabs in a sidebar), and per option `marker` (in place of `icon`) and `ariaLabel` (when the visible label is abbreviated). Default label-sized tabs can scroll horizontally. Keep underline borders inside the row: negative bottom margins create vertical overflow in a horizontal scroll port.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Layer / data-source on-off                               | `ToggleRow` (`toggle-row.tsx`), `layout="tile"` for grids.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Multi-select filter chips                                | `FilterChipGroup variant="filled"` + `SelectAllActions` (`text-button.tsx`) in the group heading.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Notes, warnings, errors, loading text                    | `InlineAlert` (`tone`, `title`, `loading`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Floating notifications                                   | `Notification` (`notification.tsx`) joins the one stack `Shell`'s `NotificationProvider` places: bottom-right, full width on phones. `tone` (`error` is an alert, the rest polite), `title`, `message`, `icon`, `progress`, `action` (beside the text), `actions` (below), `onDismiss`. Render it while your state lasts (a job, an error); `useNotifications().push` for one-off events. Never position a notice yourself.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Explanations a reader needs once                         | `InfoTip` (`info-tip.tsx`, app-level): an (i) button whose bubble opens on hover or focus, pins on click or tap, closes on Escape, and renders in a portal so a scroll port cannot clip it. `showLabel` prints the label beside the icon. Field helpers can take a `hint` that puts one beside the label, outside the `<label>`, so it never becomes the input's name. Keep warnings inline in `InlineAlert`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| What a button does, on its own hover                     | `HoverTip` (`info-tip.tsx`): `InfoTip`'s bubble on a control of its own, shown when the pointer rests on the child or the keyboard reaches it, closed on leave, press, Escape or blur. It replaces a native `title`; it cannot be pinned and takes no pointer events, so keep links out of it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| A scrollbar, anywhere                                    | Nothing to add: every scroller gets the application's overlay scrollbar (**Scrollbars**, below). Never `scrollbar-gutter: stable`, a `::-webkit-scrollbar` rule or a scroll-area component of a page's own.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Label/value details                                      | `KeyValueRows` (`variant="stack" \| "divided" \| "grid"`, `size`), falsy rows skipped                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Selected item card                                       | `SelectedItemCard` (hover follows `tone`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Search field                                             | `SearchInput` (`icon`, `onClear`, forwards `ref`); 16px on phones so iOS does not zoom. It marks itself as the target of the map search shortcut; pass `data-map-search-input="false"` on secondary search fields in the same sidebar.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Search with a result list (combobox)                     | `useSearchCombobox`, `SearchComboboxInput`, `SearchResultList` (`search-combobox.tsx`). Use these before hand-rolling a combobox; see **Search comboboxes** below.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Search in a dialog (site search, Find tools)             | `SearchPalette` (`search-palette.tsx`): the one dialog both searches open. Never a second search dialog with its own markup or CSS; see **Search palette** below.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Small link-style actions                                 | `TextButton` (`tone`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Tags and counts                                          | `Badge` (`badge.tsx`: `tone`, `variant`, `pill`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| "View source" links                                      | `ExternalLink` (`variant="link" \| "button"`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |

### Layers lists

A map's Layers pane is `MapLayersPane` (`src/components/map-layers/MapLayersPane.tsx`): the task
pane titled _Layers_ (docked beside the map on a wide screen, a sheet on a narrow one), _Hide all_ /
_Show all_ as an eye in its title bar beside Close (`LayersHideAllButton`, through `RibbonTaskPane`'s
`actions`; open while anything shows, like each row's eye), and the list's groups. The groups and rows are `LayerTree.tsx`:

- `LayerBranch`, a row that folds, with its actions (`LayerEye`, quiet buttons in
  `layerRowActionClass`/`layerQuietActionClass`) beside the toggle;
- `LayerSwitchGroup`, a named group of `MapLayerSwitch` rows with one eye for all of them, and
  `LayerSwitchRow` for one row (its `status` a word beside its name); A click on a layer's name does
  what its eye does. Its options, a quiet ⋯ or a right-click on the row, are _Show only this layer_, _Hide all
  others_ and showing or hiding all. They reach the whole list where it is wrapped in `LayerListProvider`
  (`MapLayersPane` does it), and only the row's group where it is not;
- `BaseMapGroup`, the basemap with its _Change_ (and an eye only where the map can hide it) and the
  map's own backgrounds, switched through `baseMapSwitch`;
- `GalleryLayerGroup` (`src/components/layer-gallery/`), the layer gallery's layers with their
  settings and _What's here?_ (`docs/layer-gallery.md`).

A layer read from the network (imagery, a gallery layer) is `alone`: _Hide all_ and a group's eye hide
it, and only its own eye shows it again. The road designer's Layers (`ReferencePanel.tsx`) builds
its pane from the same pieces, with the project's layers, roads and terrain; the visual quality plan
and the LiDAR maps (`LidarLayersControl`, docked by `LidarToolLayout`) use `MapLayersPane` as it is.
Never give a page its own tree, row or _Hide all_.

### Search comboboxes

A text box that drives a result list through `aria-activedescendant` (focus stays in the box) is
`useSearchCombobox` plus its two renderers in `search-combobox.tsx`. The ribbon tool finder, the
site search, Flatten's place boxes and the searchable `AppSelect` are built on it.

- The hook takes the shown `items` and `onPick`. Arrows wrap (`loop={false}` stops at the ends),
  `homeEnd` claims Home/End, Enter picks, and keys pressed while an input method is composing are
  left alone. `isDisabled` options are never picked and are skipped unless `skipDisabled={false}`
  (the ribbon finder keeps them reachable so "Unavailable" is read out). `resetKey`, usually the
  query, returns the highlight to the first option. Only keyboard moves scroll the list, so it
  never chases a moving pointer; `scrollIntoView="always"` follows every change.
  `activateOnHover` highlights under the pointer.
- `SearchComboboxInput variant="field"` is the sidebar `SearchInput`, which takes the map search
  shortcut; `variant="bare"` is a borderless palette row (`boxClassName`, a leading `icon`,
  `onClear` and `onClose` buttons) that never takes it. The page's own `onKeyDown` (Escape, a blur
  after a pick) runs after the list's keys; `event.defaultPrevented` tells it a key was used.
- `SearchResultList` renders each option through `renderOption` (`SearchResultContent` gives an
  icon, a title and a secondary line), groups consecutive options under named headings
  (`getGroup`), and shows `empty` inside the list when nothing matches. `keepInputFocus` keeps a
  click from blurring a box whose list closes on blur; `isSelected` marks a select's chosen value
  rather than the highlight.
- Markup the renderers cannot express spreads `inputProps`, `listProps` and `getOptionProps`.

### Search palette

A search box over a result list in a dialog is `SearchPalette` (`search-palette.tsx`). The site
search (`GlobalSearch.tsx`) and the ribbon's **Find tools** (`RibbonFinder.tsx`) are both this
component, so they share one position, size, look and keyboard behaviour. A new search dialog is
a third use of it, never markup or CSS of its own.

- The caller owns the query and the filtering and passes the `items` to show; the palette owns
  the dialog, the box, the list, the empty note and the footer. Option content goes through
  `SearchResultContent` (icon, title, detail, `trailing`) so every palette reads the same;
  `getGroup` puts consecutive options under a heading.
- It sits centred across the screen with its top at `min(15vh, 6rem)` and grows down, so the box
  stays put while the list changes length. The position is the palette's own inline transform.
  Do not position it with a Tailwind `translate-*` class: the dialog's centring transform and
  the class each reset the other's axis, which once left the site search starting at the middle
  of the screen and running off a phone's right edge.
- A pick closes the palette first and then calls `onPick`, so a control the pick focuses keeps
  focus and a file picker it opens still has the click behind it. A dismissed palette returns
  focus to where it was; `returnFocus` names another element. After a pick, focus is left where
  `onPick` put it unless `returnFocus` is given.
- No key pressed in the palette reaches a page's own shortcuts. A shortcut that should still
  work while it is open (the site search's ⌘K) is handled in `onKeyDown`, which runs first.
- `status` is a line between the box and the list (sources still loading); `empty` is said in a
  `role="status"` line in place of the list; `countLabel` and `pickHint` word the footer.
  `combobox` passes `skipDisabled`, `loop`, `activateOnHover`, `scrollIntoView`, `resetKey` and
  `id` to `useSearchCombobox`.

## Form fields and ranges

Use `form-field.tsx` exports `FormField`, `StyledSelect`, `SelectField`,
`NumberField` and `NullableNumberField`. `FormField` associates a label and
help/error text with direct native children; compound controls can pass
`htmlFor` / `descriptionId`. `group` names a group of controls, and `hintAction`
puts an optional `InfoTip` right after the label's text, centred on the label
line and outside the `<label>`, so it never changes the control's name. Pass the
bare `InfoTip`: never position it (`absolute … right-0`). A compound control
should get an id and `htmlFor`, so its label stays clickable; without one its
wrapping label keeps the name for screen readers. The app's `form-field.tsx`
places it (`FieldLabelRow`) until the toolkit's `FormField` does; the road
designer's fields import the toolkit's directly, because the ribbon's quick
fields place the (i) at the end of the row from that structure.

### Dropdowns

Menus and popovers open in `<body>`, outside a page's own theme, so they take the
workspace's (`workspace-theme.ts`). A page that is always dark needs nothing more.

Every dropdown is the shared styled select; a native `<select>` is only for
multi-select. `StyledSelect` (`styled-select.tsx`) is a drop-in for a native
select: it takes `<option>` and `<optgroup>` children (through fragments, arrays
and conditionals; groups get a heading), or `options`; a component that returns
options is not rendered there, so the list stays empty with nothing reported (Street
design and the Weather Studio archive shipped that way): call a function instead
(`pgmaps/select-option-elements`); `value` or `defaultValue`;
and `onChange(event)` with `event.target.value` and `name`, or
`onValueChange(value)`. It also takes `disabled`, `id`, `name`, `title`,
`required` and `aria-label` / `-labelledby` / `-describedby` / `-invalid`, and
`placeholder` for a value that matches no option (without one it shows the
first option, as a native select does). The menu is the Radix one from `AppSelect`,
layered at `z-workspace-popover` so it opens above dialogs and fullscreen panes;
past `SEARCHABLE_FROM` (10) options it becomes a combobox with a filter box, and
`searchable` forces either way. Typing a letter on a closed dropdown opens it on
the first matching option (the filter box takes the letter in the searchable
form) and Enter picks it; it never changes the value unseen. `multiple` or a `size` above 1 renders a real
`<select>`. `AppSelect`'s `triggerTutorialId` (`RoadSelect`'s `tutorialId`) puts a live
lesson's anchor (`data-tutorial-id`) on the trigger itself
([live lessons](forestry-road-design/live-lessons.md)).

`className` is read as a native select's: width, flex, grid, margin and display
classes (`splitSelectClasses`) size the wrapper and the rest style the trigger,
which brings no border, height or padding of its own. With no class left for the
trigger, or only text ones (`text-xs`, `font-medium`), it keeps `FORM_INPUT_CLASS`. Page CSS that styled `select` reaches the trigger through
`[data-select-trigger]`. `SelectField` is `FormField` around it: its
`className` styles the trigger, `fieldClassName` the wrapper and `menuClassName`
the menu. A wrapping `<label>` or `htmlFor` names the trigger button, so
`getByLabel` and `getByRole('combobox', { name })` keep working.

For a dropdown with an options array and no native heritage, `AppSelect`
(`select.tsx`) is the underlying piece: `searchable` adds the filter box,
`searchText` gives a non-text label something to match, and an option's `group`
puts it under a heading. The road design page uses `RoadSelect`
(`dev-forestry-roads/Controls.tsx`), which sizes it like the other road fields
and reuses `StyledSelect`'s option and class helpers.

Triggers and options carry their value in `data-value`. E2E specs pick and read
dropdowns with `tests/e2e/styled-select.ts` (`choose`, `expectSelected`,
`selectedValue`, `optionLabels`, `optionEntries`, `optionDisabled`,
`selectTriggers`), since `selectOption`, `toHaveValue` and `option` locators only
work on native selects. Unit tests that render a page without a DOM (react-test-renderer
under Node, or static markup) mock `@/components/ui/styled-select` with
`StyledSelectTestDouble` (`styledSelectTestDouble.ts`), a plain `<select>` with the
same props: Radix's menu needs `window`, and a closed menu renders no options.

Radix renders a closed dropdown's whole option list on every render. `AppSelect` therefore keeps
its handler stable and reuses the option list while the options read the same (text labels, value,
disabled, title), so a page that re-renders often skips its menus. A list with a non-text label is
rebuilt each render; on a hot path, give it text labels.

To skip a large subtree whose parent rebuilds its props each render (inline handlers, object
literals), wrap it with `memoWithLatestHandlers` (`src/lib/memoWithLatestHandlers.ts`). Function
props become stable proxies to the latest handler; name an object the parent spreads afresh each
render (a workspace) in `bags` to proxy its functions too. Top-level objects compare by content, a
bag's fields by identity. Nothing else is copied, because subtrees compare objects by identity: a
first version copied every object holding a function, and the road template editor, which checks
`candidate.source === workspace.source`, discarded its edits on every render. A value the subtree
shows must arrive as data, never through a function's identity. The road design sidebar is the
reference.

Numeric fields take `value` / `onValueChange` and retain partial drafts. Choose
`updateOn="change" | "commit"` and `clampOn="change" | "commit" | "never"`
explicitly when adapting an existing editor. Required blank input restores the
current value unless `blankValue="zero"`; nullable blank input stays `null`.
`invalidValue="null"` is opt-in for nullable imported fields. Supply `unit` or
`suffix` rather than rebuilding unit rows. Source precision is retained by
default, and untouched blur does not emit a rounded value. Road adapters request
`precision={6}` and `stepMode="increment"` to retain their existing edit/keyboard
convention. Other numeric fields keep native arrow-key step alignment by default.
A unit drawn beside the box narrows it; in a grid of fields put the unit inside
the box with `{...unitInside()}` (`src/components/ui/form-field.tsx`), which keeps
the box its column's width and hides the browser's spinner under the unit.

`NumericRangeField` (`numeric-range-field.tsx`) shares the label, numeric
`onChange`, value/unit readout and description for a range. Supply `display` for
a formatted value, `layout="inline"` for a compact engineering header, or
`renderControl` for an existing custom slider. Its native input forwards refs
and native attributes. Keep host recalculation timing in the caller.

For an option checkbox ("Hide tile-edge candidates") use `CheckboxField`
(`label`, `checked`, `onCheckedChange`, optional `description`); `aria-label`
and other input props reach the native checkbox. A layer or data source switched
on and off stays a `ToggleRow`.

## Document contents

`DocumentContents` (`document-contents.tsx`) is the contents section of a file a
tool prints: a report, a report package, a plot book, a VIA report. It shows what
each part is set to, a preview beside the list, the order and the presets, in one
place. The rules are `src/lib/documentContents/contents.ts` (moves, counts, the
count line, the move announcement, applying a stored order), free of DOM access
and unit tested; the component only draws them. Never give a file its own
checkbox grid, placement dropdown grid or up/down list for its parts.

- **One list in print order.** `parts` are `ContentsPart`s in the order they
  print, each with a `key`, a `label` and a `state`. `groups` put consecutive parts
  of one group under a small heading with "n of m" and, in a two-state list, a
  switch for the group. A part that is left out stays in its place, dimmed, so it
  comes back where it was.
- **States.** `choices` defaults to `ON_OFF`. Two choices draw a checkbox labelled
  by the part's name; more draw a compact dropdown per row, named
  `${part.label}: ${stateLabel}` ("Culvert schedule: where it goes"). `onState`
  writes one part; `onStates` writes All / None (two-state lists) in one change.
  Without `onState` the list is read-only. The count line is `contentsSummary`
  ("17 of 20 print") unless the caller passes its own `summary`.
- **Shown on the row.** A `locked` part shows a lock and its text ("Always
  printed") and has no control. An `unavailable` part keeps its place with its
  control disabled and the reason printed on the row, not only in a tooltip.
  `detail` is a word or two ("p. 4–6"), `note` is a sentence under the name about
  the part ("Changed since its capture: captured again on Download"), on its own
  line after a locked or unavailable part's text, `help` goes behind an (i), and `rowAction` is the caller's own small
  control at the row's end. `rowLead` is a small picture that leads the row (the
  Package's view thumbnails), drawn after the state control and before the name
  at the fixed size the caller gives it. In a two-state list it sits inside the
  checkbox's label, so a click on it toggles the part, with the note beside it
  under the name. It is hidden from the row's accessible name, so anything it
  shows (an empty frame's "Not captured") is said in `detail` or `note` as well.
  No row explains itself through a `title`.
- **Three ways to move, one `onMove`.** Dragging a row's grip (a 4 px threshold
  keeps a click a click; an insertion line shows where it lands; the nearest
  scroller follows the pointer near its edges; Escape or a cancelled pointer puts
  it back), Alt + ↑ / ↓ on any control in the row, and the row's ⋯ menu (Move up,
  Move down, Move to top, Move to bottom, each named with the part, and Remove for
  a `removable` part). A part moves only inside its group and never across a
  `pinned` part (`moveTargets`, `movedOrder`). Focus stays on the moved row, and a
  polite live region says where it went (`moveAnnouncement`). `onMove` receives the
  key, its new index and the whole key order. The grip takes `touch-action: none`,
  so a finger drags the row instead of scrolling the page. Without `onMove` there
  are no grips and the order is fixed; `onResetOrder` adds **Usual order**.
- **Presets.** `presets` draws the preset row: the chosen preset, shown as
  "Name · modified" once changed, and a disabled **Custom** when `value` is null;
  **Reset**; **Save as preset…** (a name field in place, never `window.prompt`);
  and **Delete** for a saved one, asked once through `ConfirmRemoveButton`
  (`deleteDetail` says what happens next when it is more than the preset leaving
  this browser). A list whose presets are records of its own (the VIA report's
  recipes) passes them as `options` and writes them itself. A list
  with no presets of its own keeps the person's through `useSavedContents(listId)`
  (`use-saved-contents.ts`, `localStorage` key `pgmaps.documentContents.<listId>`,
  rules in `src/lib/documentContents/savedContents.ts`): at most 30 a list, a part
  id the list no longer has kept in the preset and reported when it is applied
  (`applySavedContents`), never mapped to another part. A stored order goes
  through `orderedKeys`, which gives a new part its default place.
- **Preview.** `preview` is the caller's picture of the `selected` part, or of the
  whole file when none is selected (`previewLabel`, "Whole report"). A row's name
  is then the button that selects it, and `focusKey` brings a row into view and
  rings it (a click on a heading in the preview). From 680 px wide the list and
  the preview sit side by side, each column scrolling on its own and the element
  filling its parent's height (give it a `min-h-0 flex-1` pane); below 640 px they
  stack, list first, and flow (`CONTENTS_FOLD`, measured through `useElementSize`
  and `useSizeFold`).
- `beside` is for the caller's own controls that belong with the contents (a front
  page choice, chart options), drawn under the list, and `actions` for its small
  links in the heading's line ("Edit here", "Change in Package"), after All /
  None. `data-*` props reach the root,
  which is a region named "`title` of `subject`" ("Contents of the report").

E2E specs drive it with `tests/e2e/document-contents.ts` (`contentsList`,
`setContentsState`, `moveContentsPart`, `chooseContentsPreset`,
`saveContentsPreset`, `contentsCountLine`, `contentsOrder`).

## Document titles

A printed file's title follows a name the tool already has until the person types their own, and clearing it
follows the name again. One rule (`src/lib/documentTitle.ts`, DOM-free) and one field
(`DocumentTitleField`, `src/components/ui/document-title-field.tsx`) do this for every tool:

- Store only a title the person typed, as an optional key: `storedDocumentTitle` trims it and turns a blank into
  `undefined`, `withDocumentTitle` writes no key for one that follows, and `parseDocumentTitle` reads a saved file
  tolerantly. A project that never set a title is saved exactly as before.
- Print `documentTitle(stored, follows)` wherever the document printed the followed name. Never copy the name into
  the stored title: renaming the project must still rename every document that follows it.
- The field shows the followed name as its placeholder, says "Follows …" while nothing is set, and offers
  _Follow … again_ once something is. It keeps the text as typed while the stored title drops a trailing space.
  Put it above the output's settings in Save & export, once per output that prints a title, never a page's own
  title input. `followsLabel` names what it follows ("the project name", "the licence and cutting permit").
- A printed document is named from its title (`titleFileStem`); a data file (a project file, a design, a surface,
  GIS layers) keeps the project's name, which a program reading it back takes as the project's.
- Keep the title out of anything that starts or stales a calculation: it is a record, like the issue stamp.

Where it lives today: the road designer's `issue.title`, every output in `STAMPED_EXPORTS` (`exportName`,
`exportFiles.ts`, applied once in the page's `exportBasis`); visual quality's `reportMetadata.documentTitle`, the VIA
report's line under its kind (`reportSubtitle`, following `reportTitleFollows`); block planning's `Plan.title`
(`setTitle`), the summary's heading (`SUMMARY_HEADING`, `exportFileName`).

## Shares and distributions

`ShareBars` (`share-bars.tsx`) draws rows of percentage bars against a fixed
`max`: `layout="inline"` for a distribution across bins (the LiDAR return-height
profile), `layout="stacked"` with two `series` to compare A and B per row (the
forestry plot fingerprint). `StackedShareBar` splits one bar into coloured
segments, e.g. a recorded species mixture. A gradient legend with more than two
labels is `MapGradientLegendItem ticks={…}`.

`MarkedBar` (`marked-bar.tsx`) is one bar from zero with an optional line at a target or
limit, for a figure in a table or list; `null` draws the track alone, for a value not
known. `MarkedBarRow` adds the name and the figure, aligned down a group (the block
planner's yearly bars).

A legend that mixes points, lines and areas goes in `LegendList` (`legend-list.tsx`).
Write its `LegendItem`s in any order and each kind is kept together, the first kind
first. Set the order by hand with `order`: labels to put first, or `"given"` for the
order written. Rows built from data use `legendOrder` (`src/lib/legendOrder.ts`), as
`LegendSections` does; a section there takes `order: 'given'`, and `alignLabels` puts
marks of different widths in one column so the labels line up. Every row goes in a
section: one put after it misses the group's spacing and colour. A legend that lists
layers in the order someone stacked them keeps that order.

`ValueHistogram` (`value-histogram.tsx`) draws a histogram from `histogram()`
(`src/lib/histogram.ts`, DOM-free and unit-tested): equal-width bins over a
`domain` (a fixed one compares readings on the same bins), a value on a break in
the bin above, the top edge in the last bin. Values outside the domain and NaN or
masked values are counted as below, above and missing and stated under the axis,
never folded into a bar or read as zero. Bars take `bg-primary` unless the page
passes `barColor` (a map's own ramp, which, like a legend's colours, stays fixed
under a theme); `markers` draw a mean (`strong`) or a threshold (`muted`). The
Sentinel-2 area series in the road designer uses the compact layout.

For a histogram that users can inspect, pass `plot={GraphKitHistogramPlot}` to
`ValueHistogram` as in the CANUE graphs drawer. Import the plot in the caller so
the standalone road designer can use the compact chart without pulling in the
interactive renderer. GraphKit draws a numeric axis and positions markers
at their measured values. Empty bins remain accessible by pointer and keyboard.
The chart and the report use the same bins. Use `figureLabel` to name the report
button.

## Copy actions

Use `CopyButton` (`copy-button.tsx`) or `useClipboardText`
(`src/hooks/useClipboardText.ts`) for copy feedback. Each instance owns
`idle` / `pending` / `copied` / `failed` state, the text/error, and timer cleanup.
`copy` accepts text or an async text producer and returns whether copying
succeeded. `resetAfterMs` / `failureResetAfterMs` control feedback lifetime;
zero keeps feedback until reset. Superseded async attempts cannot overwrite a
newer result.

Hosts provide serialization, manual-copy UI and an optional transport/fallback.
`CopyButton.onResult` receives `{ copied, text }` for that UI. Missing clipboard
support is a failure. `copyTextWithSelection` is an opt-in compatibility fallback
that restores focus and selection; AVAST and dataset-information adapters retain
their existing specialized fallback behavior. Keep serialization errors distinct
from clipboard rejection when presenting a share-link failure.

### Copying a picture

A map image, a sheet or a figure is copied as PNG with `CopyImageButton`
(`copy-image-button.tsx`) over `copyImageToClipboard` (`src/lib/clipboardImage.ts`).
Give it `png`, a function that makes the PNG, the same one the Download beside it uses.
The button calls it in the click and hands the clipboard the _promise_ of the picture,
so the write starts inside the click and the picture renders while it waits. Safari
refuses a clipboard write that starts after an `await`, so never render first and copy
after, and never call `copyImageToClipboard` from a timer or an effect. The button shows
_Copying…_, _Copied_ and the failure's reason in words (denied by the browser, not a
PNG, the picture could not be made). Where the browser cannot copy images (no
`ClipboardItem`, or a page that is not https) it renders nothing by default, leaving
Download; `whenUnsupported="explain"` shows it disabled with the reason behind an (i).
It sits beside Download, never in place of it.

## Saving a file where the person chooses

A file too large to build first (a LAS of several gigabytes) is written in pieces through `saveFileStream` (`src/lib/saveFile.ts`), called inside the click like `saveFileAs`: where the browser has a save dialog the pieces go straight to disk at any size, elsewhere they are held and downloaded at the end, refused up front past `STREAM_MEMORY_LIMIT_BYTES`. A LAZ the person picked is saved as LAS by `LazToLasButton` (`laz-to-las-button.tsx`, over `src/lib/lidar/lazToLasRun.ts`): the same records, header, CRS and extended records, uncompressed, decoded chunk by chunk in workers and written in file order (`streamLargeLaz`).

_Save as…_ is `SaveAsButton` (`save-as-button.tsx`) over `saveFileAs`
(`src/lib/saveFile.ts`). Give it the suggested name, the file type (`mime`,
`extension`, `description`) and `content`, the same build the Download button uses
(a Blob or a string, slow or not). Where the browser has a save dialog
(`showSaveFilePicker`: Chrome and Edge on a desktop) the dialog opens first, inside the
click, and the file is built only after the person has chosen where it goes: a build
awaited before the dialog loses the click and the dialog refuses to open. A cancelled
dialog builds nothing. Without a dialog (Firefox, Safari, phones) `saveFileAs` builds and
downloads through `downloadBlob`, and the button hides itself by default, since it
would only repeat Download; `showWithoutPicker` shows it anyway. The result says
`saved` (with the name chosen), `downloaded` or `cancelled`.

Keep Download available beside Save as. The end-to-end suites wait for its download
event. Both actions use the standard `Button` size (40 px) when `size` is omitted.
In a smaller row, pass the same `size` to both. Call `saveFileAs` synchronously in the click handler
when not using the button. `rememberFolderAs` lets the dialog reopen in the folder used
last for that kind of file.

## Floating notifications

Anything that pops in over the page to report an event (an update is ready, a
job is running, a job failed, an export failed) is a `Notification`
(`notification.tsx`, from the toolkit's `/ui`). Notes that belong to a panel stay
inline in `InlineAlert`.

- **One stack.** `Shell` mounts the only `NotificationProvider`, so the app
  update prompt and a road job stack instead of overlapping. The stack sits
  bottom-right (24rem wide) on `sm` and up, full width along the bottom on
  phones, above the safe area and above dialogs and sheets (`z-notification`,
  2200). It passes clicks through between cards. Never position a notice per page.
- **Held state:** render `<Notification id=… />` for as long as the state you own
  lasts (`w.busy`, `error`). It leaves when you unmount it; `onDismiss` adds a
  close button and should clear your state.
- **Events:** `useNotifications().push({ tone, message })` returns an id for
  `update` / `dismiss`. Pushed `success` (5 s) and `info` (6 s) notices close
  themselves; the clock pauses while the pointer or focus is in the stack.
  `loading`, `warning` and `error` stay until dismissed. `duration` overrides it.
- **Card:** `tone`, `title`, `message`, `icon` (or `null`), `progress`
  (`{ value, max, label?, valueText? }`), `action` beside the text (Cancel),
  `actions` in a row below (Later / Reload), `onDismiss` + `dismissLabel`.
  `error` is `role="alert"`; every other tone is a polite `role="status"`. Other
  props, such as `aria-label` and `data-testid`, land on the card itself, so in
  e2e the test id element _is_ the status; its text is `[data-notification-message]`.
- Cards rise in once and leave at once (no exit animation), so a dismissed notice
  is gone the moment the click lands, including under `page.clock`.

## Result lists

- `VirtualResultList` for any list that can exceed ~50 rows. Do not cap with
  `slice(0, N)`; if a cap is unavoidable, say so with `ListHeader shown={N}`.
  Pass `revealKey` to scroll a row into view when it changes (a map click, a deep
  link). For a selection in a long list, render its detail under the row inside
  the list's `children` rather than above the list, where it lands out of view;
  rows are re-measured, so they can grow. Wrap it in `ResultRowDetail`, which
  continues the row's tint and left bar, rather than a card of its own. BC
  Assessment is the reference. It scrolls by the nearest
  `data-map-sidebar-scroll` ancestor and draws no row without one: a list that
  can be shown away from a sidebar (a `Projectable` piece moved into a dialog)
  sits in `SidebarScrollFallback` (`sidebar-scroll-fallback.tsx`), which adds
  nothing inside a sidebar and is a bounded scroller of its own elsewhere.
  Two toolkit faults are still worked round in visual quality: in a `hidden`
  panel every row measures 0 × 0 and the list sets state without end, so it
  renders only in the panel shown (`stepShown.ts`); and it takes the arrow
  keys, Home and End from fields inside a row, so a row's fields sit in an
  element with `keepFieldKeysInRow` (`virtualRowKeys.ts`). Do the same in a
  new tabbed panel or a row with fields until the toolkit fixes them.
- `ResultRow` for a row (marker, title, subtitle, meta, trailing value,
  `selected` + `accent`, aria-pressed).
- `ListHeader` for the "N items" line, `ListState` for loading / error / empty
  (with `onReset`), `EmptyHint` for a small empty note inside a panel.
- `StickyListToolbar` + `useStickyListToolbar` + `FilterToggleButton` +
  `ResetFiltersButton` (`sticky-list-toolbar.tsx`) pin search, filters and sort
  above a long list. `useRevealBelowSticky` scrolls a newly inserted card
  (e.g. the selected item) into view under the toolbar. The food map sidebar
  is the reference implementation.

## Layer workspaces

Felt-style "layers, legend, table" pages. `/dev/data` is the reference.

- `LayerListItem` (`layer-list-item.tsx`): one layer in a list that is also
  the legend. It shows the swatch, the name, a line of facts (rows, snapshot
  date), a loading or error state, an `actions` slot for an `ActionMenu`, and
  an eye toggle. `children` are the legend rows, hidden while the layer is off.
  `onOpen` makes the name a button that opens the layer's own panel.
  `LayerSwatch` draws the mark on its own (`fill`, `line` or `point`); the
  feature table uses it too.
- `ActionMenu` (`action-menu.tsx`): an overflow menu with actions,
  `checked`/`radio` items, separators and labels. Arrow keys, Home/End and
  Escape work, and Escape returns focus to the trigger. Pass `trigger` to
  replace the "⋯" icon, for example with a column header's label. An item with
  `to` is a link in the app and one with `href` a link to another site, in a tab
  of its own. `label` is
  always the trigger's accessible name.
- `AnchoredPopover` (`anchored-popover.tsx`): the portal panel `ActionMenu` is
  built on. Use it on its own for small read-only panels, such as column
  statistics. It flips above the anchor when there is no room below, and
  closes when its anchor has no size (a hidden mobile copy). Neither piece
  belongs inside a modal dialog: the portal sits outside the dialog's focus
  trap.
  A `FullscreenPanel` stacks above the portal's level and keeps Tab inside itself,
  so a popover opened from one needs `container` set to that panel.

### Popovers and nested layers

Every floating layer the app draws itself closes by one rule, `useDismissLayer`
(`src/components/ui/dismiss-layer.ts`): `AnchoredPopover` (so `ToolbarPopover`
and `ActionMenu`), `InfoTip`'s bubble, the feature table's layer picker and the
Labs export menu use it. A press outside the layer, or Escape, closes it, but
never while a layer opened from inside it is open: a `StyledSelect`'s list, a
nested popover, a `ColorField`'s picker, a pinned (i). That layer takes the
press or the Escape and closes alone; the next Escape closes the panel under it.
A layer is any open element marked `data-floating-layer` that sits inside the
panel or after it in the document (portals append as they open; `hasLayerAbove`).

Two things made the old target test wrong. An open `StyledSelect` is a Radix
Select, which is modal: while its list is open the body takes no pointer events,
so a press anywhere in a panel portalled into the body lands on `<html>`, and the
panel read it as a press outside (`pressIsInside` reads such a press by its
point). And Radix listens for Escape on the document, after a panel's own
listener on the window, so one Escape closed both. Give a new portalled layer
`data-floating-layer`, and a hand-made menu the hook, never its own `pointerdown`
and `keydown` listeners. The toolkit's own hand-made panels (`MapLayersControl`,
`MapTimeline`'s options, `PanelWindowButton`'s menu) still test the target alone;
the rule belongs upstream in `@pgmaps/geo-toolkit` for them.

- `ToolbarPopover` (`toolbar-popover.tsx`): an icon button that opens a small
  panel of form controls, with a count of the settings in force, so a narrow
  toolbar stays on one row at any pane width. `ActiveFilterChip` shows one such
  setting beside the closed button and clears it. It sets `container` itself when
  its button is in a `FullscreenPanel`. Pass `children` as a function to get a
  `close` for a control that starts work elsewhere, and `open` with `onOpenChange`
  when the page also opens the panel itself (the LiDAR toolbar's _Point cloud_,
  which the sidebar's _Show 3D points_ opens). The road design station table is the
  reference: in a panel it portals both buttons into the panel header
  (`variant="ghost"`, `buttonClassName="size-8"`, `align="end"`) through
  `useChartHeaderControls`, and its chips take a row only while a filter is on.
- `FileDropTarget` (`file-drop-target.tsx`): wraps a map. While files are
  dragged over it, it shows a "drop to add" overlay, then hands the parent a
  `File[]`, or with `onPickedFiles` (and `onError`) the `PickedFile[]` of
  `filesFromDrop`, dropped folders walked. Dragged text and links are ignored.
  A drop field inside it that takes its own drop keeps it. A page that cannot
  add a wrapper element spreads `useFileDrop`'s `dropProps` on its own
  positioned element and renders its `overlay` (the road designer's workspace).
- `ColumnStatsSummary` (`column-stats.tsx`): Felt's column stats: rows with a
  value, empty rows, distinct values, min/median/max/mean/sum for numbers, and
  the most common values for text. Pass the column's own `formatValue`.
- `MapFeatureTablePanel` (`components/map/MapFeatureTable.tsx`) opts into a
  column header menu with `sortable` (Sort ascending/descending, Reset sort,
  read through each column's `getSortValue`). `renderColumnStats(columnId,
rows)` adds "Column stats" to the same menu. Its phone card is mounted only
  on phones. An open `MobileFeatureCard` makes `MapSectionLayout` swallow the
  next sidebar click at any width, so keep feature cards behind
  `ResponsiveFeatureDetail` or an `isMobile` check.

Logic for these pages lives in `src/lib/` and has no DOM access:

- `featureAttributes.ts` infers column types, display names and formats from
  GeoJSON properties. Overrides set curated names, formats and order; the
  bookkeeping columns (OBJECTID, GlobalID, Shape\_\_\*) go last. The module
  formats cells, sorts values and computes `columnStats`. Use one schema for
  the table, popups, tooltips and legends.
- `layerStyle.ts` holds a layer's style as data (`simple`, `categories`,
  `range`, `size`). One object yields the MapLibre colour and size
  expressions and the legend rows, so the layer and its legend cannot drift
  apart. Classes come from the toolkit's `resolvePaletteScale`.
- `geoFileImport.ts` reads dropped files (GeoJSON, zipped shapefile, KML, CSV
  with latitude/longitude columns) into a FeatureCollection in the page. Its
  `GeoFileImportError` messages are written for the person who dropped the
  file.

## Explaining a calculation

Index Lab and Block Planning share `CalculationFormula` and `CalculationTable` from `@/components/ui/calculation-results`. Use the formula component for a selectable, copyable expression. Supply `copyText` when surrounding notes belong only on screen. Pass the table its caption, ordered rows, stable row keys and labelled column renderers. It uses the forestry tools’ `EngineeringTable`, identifies each row for screen readers, and displays missing readings as unknown while preserving zero.

Each tool supplies its units, assumptions and the meaning of a change. Index Lab compares rank and score across its stress tests. Block Planning compares class movement and changes to its review flag across disturbance dates. A tool that runs an on-demand comparison in a dedicated worker can use `useWorkerCalculation` with a worker factory and a result callback. Clearing or replacing a calculation discards old replies, and unmounting terminates the worker.

## Table view

Any map page with rows offers the same table: a docked pane on desktop, a
`MobileFeatureCard` on phones, search, sort, column stats, column show/hide, CSV
of what is shown, All/Visible, fly-to on row click, and `?table=&row=` links. A
page supplies rows and columns and nothing else. Remediation is the reference.

```tsx
const sources = useMemo(
  () => [
    defineTableSource<Site>({
      id: 'sites',
      label: 'Sites',
      color: SITE_COLOR,
      shape: 'point',
      rows: filteredSites, // what the map and filters show right now
      columns: SITE_COLUMNS, // module-level, or memoized
      getRowId: (site) => String(site.id),
      getRowCenter: (site) => site.geometry.coordinates as [number, number],
    }),
  ],
  [filteredSites],
)
const table = useMapTable({ sources, selectedRowId, onSelectRow: selectSite })

<MapSectionLayout table={table} sidebar={sidebar}>
  <Map deferResize={table.deferResize}>
    <MapTableBridge table={table} />
  </Map>
</MapSectionLayout>
```

- **Rows must match the map.** Pass the page's filtered rows, never the raw
  dataset. A table that disagrees with the map is worse than no table.
- **No rows to offer:** pass `sources: []` (a tiles-only page, or while the page
  has no usable data) and no button shows. A source still loading sets
  `status: 'loading'`.
- **Columns:** `textColumn`, `numberColumn`, `dateColumn` (`tableColumns.ts`) give
  each kind of value its width, sort, CSV value and statistics. A CSV holds the raw
  number; `format` only changes the display. For inferred GeoJSON schemas use
  `attributeTableColumns`, which starts source ids (OBJECTID, GlobalID) hidden.
- **Downloads:** the table's menu offers CSV and, where the labels name it
  (`downloadXlsx`), an Excel workbook (`tableXlsxBytes`, exceljs loaded only on the click):
  the same columns as the CSV, numbers kept as numbers, empty values as empty cells, the header
  frozen. A column whose cells carry a unit on screen ("9,897 ha") names it for the files with
  `exportHeader` ("Area (ha)").
- **Word:** `exportWord` in the labels enables the setup dialog. It uses the
  displayed rows in sort order, including rows outside the scroll window.
  `MapTableSource.word` can set defaults or disable the action with `false`.
  See **Word table exports** below.
- **Button:** `MapSectionLayout table={…}` puts it in the map's top-left corner. If
  the page has other actions in that corner, pass `inlineButton: true` and put them
  in `<MapTableToolbar table={table.action} actions={actions} />` from
  `@/components/ui/map-toolbar`.
  This keeps Table first and leaves room for the zoom controls and phone toolbar.
  In a dedicated workbench toolbar, use `table.action` as the first `ResponsiveToolbar`
  action as in `InventoryToolbar`. It follows the row's size and drops its caption when
  space is tight. Standalone `table.button` uses size `sm` and shows an icon on phones.
  Set `buttonSize` to `field` or `xs` in a denser row. Pass `buttonText: null` for an
  icon at every width and use `buttonLabel` for the accessible name.
- **Table as a view:** where the map is a small panel beside other content (the
  water temperature station browsers), pass `fill: true` and swap map and table
  with `MapTableSwitch` (`src/components/map/MapTableSwitch.tsx`): the
  pane fills a container the page sizes in the map's place, with no corner
  button, grip, close button or phone card. It has no All/Visible either: the
  map is hidden, so there is no view to be inside, and it lists every row.
- **One line for a panel and its table:** in a tiled workspace, frame the table with `TileBarePane` and pass its button as
  `titleBar`. The table's bar is then the panel's title bar, with full screen at its end. In a `TilePane` it has two.
- **Stepping through rows:** `onShownRows` is told the rows as the table lists them, searched and sorted, so a page's own
  _Next_ follows the table (the UNBC photo workplace). Pass a function that stays the same from render to render.
- **Camera:** rows fly by default. Pass `flyOnSelect: false` when `onSelectRow`
  already moves the camera, so the two do not fight.
- **URL:** pass `url: false` on a page that writes its URL outside the router
  (aqmap, a hash, share tokens), or that replaces its search params wholesale.
  Row ids go in the URL, so keep them stable across reloads, never an array index
  into filtered rows.
- **Several layers:** one source per layer; the table's title becomes a layer
  picker. Use `rows: () => …` when building rows is costly.
- **Language:** pass `labels` (every word the table adds), `buttonLabel` and
  `buttonText`. The AQ map's `aqTableLabels` is the reference.
- `useMapTableState` is for a page that must know the open table before it can
  build its sources, as `/dev/data` does to fetch that layer.
- Keep sidebar lists: they are for quick picking, the table for comparing.
- Schedules on the forestry tools stay `EngineeringTable`. The table is for rows
  that sit on the map.

- **Sorting and widths:** pressing a header sorts by it (ascending, descending,
  then off); the chevron beside it opens the column's menu (each direction,
  reset, column stats). Dragging a header's right edge sets the column's width;
  arrow keys on the edge step it 16 px, and a double-click or Delete returns
  the column to its flexible width. Widths and hidden columns are kept per
  layer while the page is open.

Search matches a prebuilt index and each keystroke is deferred. `tableGridLayout`
gives the grid a definite width on purpose: sized to its content, every flexible
track grows to the longest cell in any column. A dragged column is a fixed
track; the others still share the spare width.

## Data tables

Two kinds of table, one look:

| Rows                                                             | Use                                                                                |
| ---------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Features on a map (search, sort, All/Visible, fly-to)            | `useMapTable` (**Table view**, above)                                              |
| Anything else: schedules, records, results, samples, comparisons | `EngineeringTable` inside `TableFrame`, or `DataTable` when the columns say it all |

`TableFrame` (`src/components/ui/table-frame.tsx`) is the frame every
`EngineeringTable` sits in, so no page writes its own scroll box:

- **Box:** scrolls both ways, rounded border. It keeps a sideways swipe from
  turning into the browser's back gesture (`overscroll-x-none`), and holds a
  vertical scroll only when it scrolls vertically itself (`maxHeight` or `fill`):
  a box that only scrolls sideways passes the wheel to the page, or a page under
  a wide table would not scroll with the pointer over it. The table's own
  outer rules are dropped inside it, so an edge is drawn once. Pass
  `bordered={false}` where a card, dialog or schedule panel already frames it.
- **Height:** `maxHeight="max-h-80"` caps it; `fill` takes the rest of a flex
  column. Without either it grows with its rows and only scrolls sideways.
- **Header:** sticks by default (`z-10`, above `engineeringPinnedColumnClass`).
  Never add `sticky top-0` to a `<thead>` inside a frame. A pinned header cell
  takes `z-20`, pinned body cells `z-[1]`. The one table left unframed on purpose
  is the road tool's Compare alternatives: its header sticks to the panel it
  shares with the vertical alternatives editor, and a frame would stop that.
- **Ref:** a ref on `TableFrame` is the scroll box, for a page that scrolls it
  (Projects on a page change, the station table to its selected row).
- **Footer:** `count` (with `total` for "12 of 40 rows" and `noun` for the
  word), `csv={{ fileName, content }}` for a CSV button labelled **CSV**, and
  `actions` for other buttons. A CSV that sits in a page toolbar with other
  exports (`ScheduleToolbar`, an export menu) stays there.
- **Empty:** `empty="No casings."` replaces the box when `count` is 0.
- **Name:** `label` names the scroll box, makes it reachable from the keyboard
  and names the CSV button. Give it whenever the box scrolls.
- Keep a `data-testid` on the frame: it is passed to the scroll box.
- **Selected row:** `EngineeringTable` tints an `aria-selected` row rose; pass
  `selectedTone="primary"` where the row is a choice (the legal review's findings).

`DataTable` takes `rows`, `columns` (`key`, `label`, `unit`, `value`, optional
`render`, `align`) and `rowKey`, renders the header with units, aligns numbers
right, shows blanks as an em dash, tints `isSelected` rows and builds its CSV
from the columns' `value` (`csv: false` leaves a column out). Put a button in a
cell for a row that opens something; rows themselves are not clickable.

A plain `<table>` is for text laid out in a grid (a legal provision's own
table, a key) or a picture's legend, never for data.

### Word table exports

The map table and CSV-enabled `DataTable` offer the same Word dialog.
Pass `word={false}` to opt out, or supply a `WordTableOptions<Row>` object
to enable a layout, including on a `DataTable` without CSV. For example,

```ts
word: {
  thumbnail: (row) => row.thumbnail,
  rowsPerPage: 3,
  fields: [{ id: 'name', heading: 'Name', width: 2 }, { id: 'year' }],
  blankColumns: ['Include', 'Notes'],
}
```

Field ids are map column ids or data column keys. Widths are relative shares.
A field can override its Word value with a function of the row. Remaining
exportable fields start unchecked. Hidden map columns and data columns without
a value or with `csv: false` stay out. Another view of the same data can use
`TableWordButton` with the filtered rows and fields, as the map library does.

`DocumentContents` controls headings, order, blank columns and presets. Presets
save settings under `pgmaps.documentContents.table-word`, with no row values,
image addresses or document title. The Word writer loads on demand. It uses
Document Kit to write one editable table per group with a fresh header, whole
rows and a page break before each subsequent group. Long text can require more
pages. Only an enabled thumbnail column requests images, with credentials and
referrer omitted. Unavailable images are counted and marked in their rows.

### Hidden panels are inert

A panel that stays mounted while hidden (a closed popover, an (i) bubble, a
folded layer row, a closed `DialogShell`) is made inert so its controls take no
focus and no clicks. In JSX that goes through `inertProps(on)`, the toolkit's
(`@pgmaps/geo-toolkit/ui/inert-props`, re-exported as `src/lib/inertProps.ts`),
never `inert: ''`: React 19 knows `inert` as a boolean and drops the empty string
with only a console warning, leaving the hidden panel focusable. React 18 wrote it
only as a string, and the toolkit still supports both. Setting the DOM property
(`node.inert = …`) behaves the same in either and needs neither.

## Dialogs

- `DialogShell` (`dialog-shell.tsx`): pinned title row with a finger-sized
  close button, optional header (toolbar, summary, notes), scrolling body,
  optional footer. Bottom sheet on phones; on phones only the title row stays
  pinned.
- `RecordDialog` (`record-dialog.tsx`): one record's history and its source,
  with "Data from …", source link, `footerActions`, `footerStart`. It has no Close
  in the footer: the pinned title row's close button is always in reach.
  `RecordEmptyState` when the record has nothing to show. Headline numbers go in `summary` as
  `StatGroup variant="tiles"`, and what they cover in `context`. Each dated entry of the history
  is a `RecordEntry`: a title, a line of facts, and details that open in place. Show the whole
  history as one list, with headings where a filter's period starts and ends, rather than a switch
  between two views or a second screen with a Back button.
- `PanelDialog`: settings, pickers and libraries (optional footer).
- `expandable` on either adds a _Full screen_ button beside the close button: the panel fills the window whatever height classes the page gave it, and opens at its own size again next time. Both Save & export dialogs use it, and open up to 80 rem wide (`style.maxWidth` through `contentProps`, which the full-screen rule overrides) so an output's settings and its preview fit side by side.

### File previews

Every preview of a file a page writes is drawn by one of three viewers that share a bar (`viewer-toolbar.tsx`: pages where the file has them, − % + and fit, _Open in a new tab_) and one set of gestures (`zoomGestures.ts`, DOM-light and unit-tested), as PDF viewers take them rather than maps: a pinch (Ctrl + wheel in Chrome, Edge and Firefox; Safari's own gesture events) or Ctrl/⌘ + wheel zooms about the pointer, a plain wheel scrolls (and moves a zoomed picture), `+`, `-` and `0` zoom in, out and fit while the viewer has focus, and a double click zooms in or fits again where a click does not already pick something. Never put a file in a bare `<iframe>` or `<img>` in a preview, and never give one its own wheel listener.

- `PdfPages` (`pdf-pages.tsx`) shows a PDF in the app's own viewer, never the browser's: pages drawn by pdf.js (`src/lib/pdfPages/pdfjs.ts`, loaded on first use, so it never joins the shell). Pass it the very `Blob` (or its address) the download writes. Pages are drawn only near the view and let go away from it, so a long plot book costs only the pages in sight; a zoom stretches the last drawing until it rests, then draws again. Fit to width never enlarges a page past 150%. The scroller is `contain: inline-size`: the fitted scale is read from its width, so a page must never widen it. `page` (a new `{ number }` each time) brings a page into view.
- `PicturePreview` (`picture-preview.tsx`) is a picture file (a sheet's PNG or SVG, an analysis sheet) on `ZoomPan` with `wheel="modified"` (`wheel="zoom"` only for a picture that fills a pane nothing scrolls, as the illustrated map workshop's drawing does, so a plain wheel zooms it as it does a map); `ZoomablePreview` is the same viewer round any drawing (an export's geometry). `onPick` makes a click (not a drag) on the picture open what sets it; a copy button goes on the bar (`toolbarEnd`), never on the picture.
- `FramePages` (`frame-pages.tsx`) is pages laid out as HTML (a Word file's pages, a workbook, a report or plot book written as a web page, a draft) in a frame with no scripts; the viewer zooms the frame's document with CSS `zoom`, fits one wider than the frame to its width, and listens for the gestures inside it. A page that listens for clicks or finds its place in the document does it in `onFrameLoad`, after the zoom. A document (the default) is drawn on white paper in either theme, as a PDF page is. A _screen page_, the HTML a preview writes to describe a file it cannot show (the project file, a zip's styles and files, what goes back to RoadEng, a JSON file's text), passes `page="screen"` and takes every colour through `screenColour` (`src/lib/screenPage.ts`, DOM-free): the viewer fills them from the app's tokens where the frame sits, again whenever the theme changes, so it follows dark mode and the Appearance theme, and opened in a new tab it keeps the light fallbacks. Never write a fixed colour or `background:#fff` in a screen page.
- `resetKey` (the output's name) decides when a viewer starts again fitted: a file written again for the same output keeps the reader's zoom and place, and `PdfPages` keeps the last pages up until the new ones are read. _Open in a new tab_ opens the same bytes in the browser's own viewer, to search or print; a `data:` address is turned into a Blob first, since a browser will not open one.

In use: every preview in the road designer's and visual quality's Save & export, the VIA report's draft (its _Pages_ and _Edit_ layouts) and its draft beside the contents.

### Zoom and pan

`ZoomPan` (`src/components/ui/zoom-pan.tsx`) lets a picture be zoomed and panned in the box it is given, as a map can: the wheel or a pinch zooms about the pointer, a drag moves a zoomed picture, and the buttons in its corner step in, step out and fit it again. Use it for a photograph or a drawing a person needs to read closely; never give a page its own wheel listener or transform for that.

- Everything inside is scaled together by one CSS transform, so marks placed in percent of the picture stay on their spots and `getBoundingClientRect` on anything inside still answers in screen pixels. Its content box is the viewport's own size: centre the picture in it, sized with `fitBox` (`zoomPanView.ts`) from the measured space (`useElementSize`).
- A mark that must keep its size on screen while the picture grows (a numbered pin, a card) reads `--zoom-pan-scale`: `scale: calc(1 / var(--zoom-pan-scale, 1))`. A control inside that takes its own drags carries `data-zoom-pan-ignore`. Controls that must stay put go in `overlay`, outside the zoom.
- `resetKey` fits the picture again for another picture; `onScaleChange` tells content that draws finer when enlarged.
- Two pictures of one size set side by side share one view through `view` and `onViewChange`, so they zoom and move together; `controls={false}` on one leaves a single set of buttons for the pair.
- A press that does not move is still a click on what is under it, and a fitted picture is never dragged. Zooming out of a fitted picture is left to the page, so a dialog still scrolls under the pointer.
- `wheel="modified"` (every file preview) zooms only on a pinch or Ctrl/⌘ + wheel; a plain wheel then moves a zoomed picture and scrolls the page over a fitted one or at an edge. The default `zoom` zooms on any wheel, as a map does. A pinch zooms either way, Safari's gesture events included (`listenZoomGestures`). `doubleClick` and `keys` add the viewers' double click and `+`/`-`/`0`.
- The arithmetic (`zoomAbout`, `clampView`, `fitBox`) is in `zoomPanView.ts`, free of DOM access, and tested there: the spot under the pointer stays under it, and a picture never leaves a gap at an edge of its box.

In use: the photo in the UNBC photo workplace (`PhotoPane`), the own photo on `/dev/forestry/visual-quality`'s Camera tab (`PhotoWithOverlays`'s `fit`) and its comparison with the model view, overlaid or side by side (`PhotoCompare`).

### Storage dialog

`StorageDialog` (`storage-dialog.tsx`) is the one panel for what the site keeps in this browser: usage and protection, the offline tools, what can be cleared, and a person's own work. The navbar opens it as **Offline and storage**; a tool that wants its own entry point mounts the same component (`open`, `onOpenChange`, optional `trigger`) and never builds a second panel. It reads `STORE_CATALOGUE` (`src/lib/storage/siteStorage.ts`): a tool that starts keeping something adds an entry there and gets a row, a size and, for a `download`, a **Clear**. See `docs/app-updates-and-caching.md`, **Managing what is kept**.

## Your details and person fields

- **Your details** (`src/branding/PreparerProfile.tsx`, model `profile.ts`) are who prepares sheets and
  reports: name, designation, registration number, own organisation, contact, and the printed logo. They are
  kept in this browser's `pgmaps-branding` IndexedDB beside the logo, never in a project or scene file. Every
  Save & export file list opens them from its first row, `PreparerProfileRow`.
- One form, two shells: `PreparerProfilePane` is the form as a pane beside a file list, and
  `PreparerProfileDialog` the same form as a modal. A dialog with a file list wraps its body in
  `PreparerProfileHostProvider` and keeps the pane mounted (hidden while another row is shown, so an unsaved
  edit survives); the row and every _Edit your details_ link inside it then select the pane. With no host they
  open the modal, so a page outside Save & export gets it with no extra wiring. Never stack the modal over
  Save & export, and Save stays explicit in both: the details are shared by every tool in this browser.
- A record copies them only on a click: `UseMyDetailsButton` with `blanksFilledFromProfile`, which fills the
  record's blank fields and never replaces one it already holds. A document prints the record, so it prints
  the same whoever's browser opens the project. Seal, signature and date are never filled. With no details
  entered yet the button reads _Enter your details…_ and opens them (the pane, else the modal), so they are
  entered once; filling the record is still a second click.
- A field that names a person (_Checked by_, _Assessor_, _Reviewer_) is `PersonInput`
  (`src/branding/PersonInput.tsx`): a plain text box with _Use mine_ under it, or _Use mine instead_ when it
  holds someone else's name. Never a field that fills itself from the profile.
- An output's options show what it prints with `PrintedPreparer`: the record's preparer line, _Use my
  details_ and the logo, with a link to Your details. With no details entered yet, _Enter your details…_
  is the only link: it opens the same form _Edit your details_ would, so the two are never shown
  together. The logo is changed there, once, for every sheet and
  report; never put a second logo control in a page. A logo may be a PNG, JPEG or SVG (`LOGO_FILE_ACCEPT`,
  `LOGO_FILE_TYPES_TEXT`); an SVG is drawn once into a PNG with its longer side at 1,200 px (`svgLogo.ts`), so
  every printer keeps reading a PNG or JPEG.

## Workspaces and engineering data

- Resizable panes: `ResizableSplit` (`resizable-split.tsx`) lays `panes` out side
  by side (`direction="row"`, drag left/right) or stacked (`"column"`, drag up/down;
  give it a parent of definite height). Each pane has a relative `size`, pixel
  `min`/`max` and a `label` that names its separator ("Resize plan and data").
  Separators are `role="separator"` with arrow-key steps and double-click reset;
  `storageKey` remembers sizes, so key it per layout. Below `splitQuery` (default
  `(min-width: 1280px)`) the panes stack with their own `stackedHeight` and a
  height handle under each; use `stackedHeight: 'auto'` for a pane that holds a
  nested split. Keep the tree shape the same across layouts so heavy children such
  as a map stay mounted. The sizing rules are pure functions in `pane-sizes.ts`.
  `/dev/forestry/road-design` is the reference.
  A pane's optional `hidden` keeps its content mounted while visible neighbours
  take its space. Active pointer resizing is shared through `pane-resize.ts`;
  the application's `Map` adapter defers WebGL buffer reallocation until release,
  scaling its existing frame during the drag to avoid white flashes. Scaling
  stretches the picture and leaves HTML markers where they were until release, so
  a map whose markers must track it through a drag passes `deferResize={false}`;
  `resizeMap` redraws in the same frame, so it does not flash. The road design plan
  does this.
- A dense chart inside a resizable pane can use `PaneChart` (`pane-chart.tsx`).
  It scales the mounted chart horizontally during a pointer drag. On release
  the chart measures its new width and redraws. Keep the chart's inputs stable
  through unrelated map updates, as the air dashboard's history panels do.
- Plot text is nonselectable through the application stylesheet (`svg`, `canvas`,
  `[data-graphkit]`, `[data-chart-container]`), covering existing and future charts.
  Keep ordinary readouts, tables and form fields copyable.
- Dense readouts: `ReadoutGrid` (`readout-grid.tsx`) lists abbreviated
  `label:` / value pairs in as many columns as fit, values right-aligned in a
  monospace face, with a `title` for each abbreviation and a `warning` tone.
- Engineering schedules: `EngineeringTable` + `ColumnHeader` (`engineering-table.tsx`),
  framed by `TableFrame` (**Data tables**),
  give ruled columns, banded rows, a tinted `aria-selected` row and two-line
  quantity / unit headers. Format numbers with fixed decimals so columns align.
  In a narrow sidebar pass `compact`: it halves the cells' side padding and lets
  row headers wrap at word boundaries, so three or four numeric columns fit without
  scrolling sideways. A text-valued cell that should wrap too takes `whitespace-normal`.
  `variant="text"` keeps the rules, banding and headers but left-aligns and wraps,
  for tables of text, chips, actions or checkboxes. `rowHeaders` styles a `tbody th`.
  Editable numbers inside one use `engineeringCellInputClass` (borderless, right-aligned,
  outlined on hover/focus, no spinner) with the field's label hidden and its `<td>` at `!p-0.5`;
  `engineeringPinnedColumnClass` keeps the identifying first column in view. The road design
  wraps this as `CellNumberField` (`dev-forestry-roads/Controls.tsx`); never put a labelled form
  field in a table cell, where every row repeats the column header above its input.
  For a header that stays in view, put the table in a scroll container and give its `<thead>`
  `className="sticky top-0"`. The table's borders are separate (`border-separate
border-spacing-0`), never `border-collapse`: a collapsed border belongs to the table, not the
  cell, so on a sticky header or pinned column it scrolls away with the rows, leaving a strip the
  rows show through and a header that shifts by a line as it sticks. Each cell draws its own
  bottom and right rule, the first cell of a row its left, and `ColumnHeader` its top. A border on
  a `<tr>` does not draw in this mode: give the cells the classes instead, and a cell that sets its
  own `border` should set only the sides the table leaves to it, or the rule doubles.
- Configurable workspaces (`src/components/interfaces/`, guide `docs/workspace-interfaces.md`):
  a tool defines each command once in its registry (label, icon, `kind`, editor) and hands it to
  the shared renderers through a `WorkspaceKit` (`workspaceKit.tsx`), with its storage name, widget
  captions and, where it has them, its brand, lesson anchors and help. Render a command only
  through `CommandButton`, whose `surface` (`ribbon`, `quick`, `header`, `toolbar`, `sidebar`)
  and `presentation` (caption breakpoint, short label, accessible name, emphasis) decide how it
  looks. `toolbar` is the borderless 28 px button for a strip of grouped tools, where one border
  round the strip replaces a border per button; `emphasis: 'primary'` fills the one that matters.
  A tool's layout file (`public/workspace-layouts.json`, `public/visuals-layouts.json`) arranges
  command and widget IDs; `WorkspaceTools` renders a top ribbon or a side guide and
  `WorkspaceHeader` a header line from the same IDs, so a new arrangement (a dashboard, a compact
  bar) is a layout entry, not new components. The page supplies one handler, one `CommandState`
  and one widget node per ID. Parse the layout file with `workspaceLayoutSchema.ts` (pure, takes
  the tool's vocabulary as an argument). `RibbonTaskPane` / `RibbonPaneHost` give a task pane
  beside the drawing when the columns have room for a 400 px view, a 12 px divider and a
  320 px panel. Measure the columns after any sidebar or guide. The panel docks at 740 px
  and stays docked down to 732 px so small changes near the cutoff keep it stable.
  When docking leaves less than 660 px for the working views, `useNarrowTaskViews` folds
  the road summary and switches Timber Volume, Block Planning and Legal Review to view tabs.
  The usual layout returns once the views have 680 px or the user closes the panel.
  When space runs out, the toolkit anchors a drawer to the right edge or a bottom sheet
  below 640 px. Only docked panels can have the shared `PanelCorner` resize grip.
  `/dev/forestry/road-design` is the reference; `/dev/forestry/visual-quality` the smallest
  adopter.
- Tiled workspaces: `TiledWorkspace` (`tiled-workspace.tsx`) lays columns of panes out in nested
  `ResizableSplit`s whose tree is the same in every preset, so a map in one pane stays mounted when
  the layout changes. Describe the tool once as a `TiledWorkspaceConfig` (storage `namespace`, the
  panel list, `TilePreset`s with the panes each hides and a two-by-two `thumbnail`) and its columns
  as `TileColumnSpec`s; `useTilePanels` remembers the hidden panes per layout, `focusedPane` shows one
  pane at a time on phones, or `splitQuery` stacks every pane instead, and `tilePaneKey` names the stored sizes. `TileLayoutPicker`
  (`tile-layout-picker.tsx`) is the preset dropdown with its `· edited` entry and the Screen presets
  & panels dialog (panel checklist, saved layouts). Frame a pane with `TilePane` (the
  `FullscreenPanel` title bar, optional `PanelCorner` grip) and `TilePaneClose` (pass `title` when
  closing does something else, such as leaving a mode). Pass a view picker as the tile's `heading`
  and keep `title` as its accessible name. `useTileView` stores the selected option with that
  layout's pane sizes. Pass `viewsEdited` to the layout picker when a view no longer matches its
  preset and restore the preset's view on selection, as in Block Planning. The road designer
  (`RoadPaneLayout.tsx`, `LayoutPicker.tsx`) and the visual-quality tool (`visualsWorkspace.ts`) are
  the references.
- Headline measurements beside a workspace: `MetricSummary` (`metric-summary.tsx`) is a titled stack
  of keyed `StatItem` rows (`MetricSummaryItem`), each hidden, value, or value and detail (a row's
  `defaultLevel: 'hidden'` offers it in the settings without showing it until chosen; read a row's
  level through `metricLevel`, never the stored choice alone); a
  right-click or Shift+F10 on a row opens its settings, and on a small screen the heading collapses
  it. An optional `qualifier` ("perspective scale", "whole road") prints under the label and joins
  it in the row's name (`metricName`), so keep labels short; a row's tooltip carries its name and,
  while only its value shows, its note. An optional `toolbar` puts controls that choose what the rows
  read (the Viewpoint summary's planned-view and block switchers) under the heading, wrapping on a
  narrow panel; without it nothing shows. `MetricSummaryLayout` puts it beside (`left`) or above
  (`top`) the views. On a small screen its opt-in `bar` puts other controls (the road designer's
  pane tabs) in the collapsed summary's row; give the summary `compactToggle` with it, so its toggle
  is its icon at the row's end and its settings sit at the foot of the open rows. Pass the summary through its `summary` slot and opt in with `resize`
  (`storageKey`, `label`, `controls`) while the summary is visible to add a saved-width separator
  on the left stack. It shares `ResizeSeparator` with `ResizableSplit`, supports dragging and
  arrow keys, resets on double-click, and leaves the views mounted; compact and top layouts
  keep their automatic sizing. `variant="pane"` fills a tiled pane instead, as hairline-ruled cards of one
  height whose labels wrap rather than truncate. `MetricSummarySettings` is the settings form for the tool's own frame
  (ribbon task pane, dialog), with `MetricSummaryReset` as its footer and `children` for a tool's
  own option; leave out `visibility`/`placement` where a preset decides them.
  `useMetricSummaryPreferences(storageKey, defaults, parse?)` keeps the choices on this device. The
  road designer's Road summary and the visual-quality Viewpoint summary are the references.
- A viewer in another view, on a plan map: `MapViewerCone` (`map-viewer-cone.tsx`) draws a dot and a
  field-of-view wedge from one GeoJSON source, so a moving viewer is one `setData`; the geometry is
  `viewerConeFeatures` and `horizontalFov` in `src/lib/geo/viewerCone.ts`. Round the viewer before
  passing it so the plan does not redraw every frame.
- Turning a viewer by hand: `MapTurnHandle` (`map-turn-handle.tsx`) is the handle on the wedge's far
  edge. A drag carries it round the arc, never off it (the pointer only gives the direction), and
  reports each bearing through `onTurning` so the caller turns its wedge with the handle, then the
  final one through `onTurn`. Keep `onTurning` to what the plan draws and write page state in
  `onTurn`: the visual-quality views of interest and the road view's look handle are the references.
  While it is dragged the map's container carries `map-handle-dragging` (`MAP_HANDLE_DRAGGING_CLASS`),
  and `src/index.css` hides the layers' hover cards and holds the grabbing cursor under it, because
  the pointer is then off the handle and over other features.

## Mobile sheets

On phones every non-modal sheet over the map belongs to one stack: the layout's
controls sheet plus each `MobileFeatureCard` (feature cards, the feature table,
CANUE graphs). The toolkit's [Mobile sheet stack](../packages/geo-toolkit/API.md#mobile-sheet-stack)
guide covers how a stack looks, how to add a card and how to test one; the
behaviour is summarised in [interface motion](interface-motion.md#mobile-sheet-stack).

- `MapSearchSheet` on `/dev/interact` is a deliberate exception: it is a modal search,
  and it reopens during its own exit, which `DialogShell` cannot do because it reports
  a close only once the exit ends. `interface-motion.spec.ts` pins this.
- New map detail on phones is a `MobileFeatureCard`, normally through
  `ResponsiveFeatureDetail`. Do not add a separate fixed bottom sheet: it sits
  outside the stack and covers, or hides behind, the other sheets.
- Give a card its own `stackId` when it should stack with others rather than
  replace them (`map-feature-table` for the table, `dev-data-feature` for
  `/dev/data` features). Cards that share an id are one sheet.
- Pass `cardKey` for a new selection (front, compact detent) and `focusKey` to
  bring an existing sheet forward without resetting it. `MapFeatureTablePanel`
  passes its layer as `focusKey`, so opening another layer's table from the
  controls brings the table forward.
- e2e: find cards by `[data-map-feature-card-panel="true"]` and header text, check
  `data-stack-role` (`primary`, `secondary`, `docked`), and tap a rear card's top
  strip to swap it. See the phone tests in `tests/e2e/dev-data.spec.ts`.

## Map overlays

- Basemap and overlays: `MapLayersControl` (`map-layers-control.tsx`) is a
  Layers button that opens a small panel on hover, tap or keyboard focus: a
  radio list of `basemaps` (`basemap`, `onBasemapChange`) and a checkbox list
  of `overlays` (`{ id, label, checked, onCheckedChange, description? }`), plus
  any `children`. Put it inside `MapControls` as a child, which stacks it under
  the zoom, compass and fullscreen buttons and opens the panel towards the
  map's middle (`MapControls` now takes `children`). The control only reports
  choices; the page applies them, as a `styles` swap or, where a `setStyle`
  would drop layers, as a raster layer under the labels. Escape or a press
  outside closes it. Clickable legend rows (`LegendItem` `onClick` + `active`)
  stay the place to hide what the page itself draws.

- Chart/panel expansion: `FullscreenPanel` provides a titled frame and full-window
  expansion button; its render child receives the fullscreen state for layout.
  Pass `heading` to put a control (such as a view picker whose value names the
  panel) in the title's place; `title` stays the accessible name and a visually
  hidden heading. Opt into `detachable` for the shared window/tab chooser, synced React portals,
  return/focus controls and lifecycle cleanup. Keep shared model state above the
  panel; local view state remounts on detach/return. Custom frames can use the
  toolkit's `usePanelWindow` and `PanelWindowButton`; `PanelWindowFrame`
  (`src/components/ui/panel-window-frame.tsx`) does that for a pane with a heading of its
  own, handing it the control to place (`MetricSummary`'s `headingActions`).
  `detachNote` says under the choices what moving costs (a map built again
  there); `detachUnavailable` says why the panel cannot move now, keeps the
  choices inert, and brings back a panel that is out. `TilePane` takes both as
  `window={{ note, unavailable }}`. Anything a panel opens in a portal follows it
  into its window through `usePanelPortalContainer`: the toolkit's dialogs and
  popovers, the styled dropdowns (`select.tsx`) and `InfoTip`/`HoverTip`, which
  also measure and listen to that window. A new portal in a panel does the
  same, or its list opens in the other window. The main workspace stays
  open while its detached panels are in use.
  `TiledWorkspace` uses the toolkit's `PanelWindowProvider` / `PanelWindowSlot`
  registry to remove detached panes and empty columns from sizing without
  unmounting them. The remaining views fill the space, and one compact
  `PanelWindowControls` button supplies Show/Return actions.
  A host can wrap its whole workspace in `PanelWindowProvider` and use
  `windowControls="external"` to place that button in its ribbon/header;
  `windowControls="inline"` shares that registry but keeps the button above
  the panes. `TileLayoutPicker` includes detached windows/tabs and their bounds
  in named layouts when it is inside that shared provider. Road design restores
  the selection through `PanelWindowLayoutRestore` even with its picker on an
  inactive ribbon tab.
  Opt into `compact` for a single-row header with smaller chrome and truncated
  long titles. `FullscreenButton` also accepts `compact` for a 32px icon button.
  `useElementFullscreen` and `FullscreenButton` support an existing dashboard
  frame. The content stays mounted; Escape or the exit button restores it.

- `MapFillLayer` accepts `interactive={false}` (fixed at mount), as
  `MapLineLayer` does: no click or hover listeners. Use it for drawn-only fills
  on a 3D-terrain map, where each hover query is a synchronous GPU readback.

- `MapCircleLayer` accepts `hoverEnabled={false}` to dismiss and suspend hover
  cards during marker dragging or another external interaction. Normal hovering
  resumes when enabled; cards also stay dismissed while the map is moving or a
  pointer button is held.

- Comparisons: `MapSwipe` (`map-swipe.tsx`) takes full-size `left` and `right`
  React slots, labels, and an optional `onPositionChange(percent)` callback.
  It reveals the right surface with a clipped divider; the caller owns camera
  synchronization. Pointer capture supports mouse/touch dragging, with Home/End,
  arrows and Page Up/Down for keyboard use. The divider updates CSS once per
  animation frame without rendering its map children on every pointer move.

- Loading: shared `Map` keeps its standard loader by default. Set
  `showLoadingOverlay={false}` for embedded editorial maps to omit it entirely,
  including the initial load. This leaves map readiness and errors intact;
  the caller supplies accessible progress text.

- Categorical raster polygons: `MapCategoricalRaster` (`map-categorical-raster.tsx`)
  loads `categorical-raster-polygons-v1` native blocks for the viewport and renders
  pickable deck.gl polygons. Supply a colour function, pick/status callbacks and
  attribution; numeric values stay in feature properties. The reusable source
  converter is documented in `vendor/bcdatamapper/datascrapers/lib/categorical-raster.md`.
  It also accepts `categorical-raster-pyramid-v1` for zoom-dependent display
  overviews, retaining the previous level until replacement coverage is ready.
  Pick callbacks include `overview: true` for generalized grids; label those
  results accordingly instead of describing them as exact cell values.
  Polygon fetch/decode/triangulation runs in a two-worker pool with transferable
  binary geometry; retain Float64 positions and use binary feature indices for
  picking. Blocks load while the camera moves: every `BLOCK_MOVE_THROTTLE_MS`
  (120 ms) of a gesture, blocks the view shows start their request and worker
  preparation (six pending, two workers, nearest the centre first), and a prepared block is
  drawn before the gesture ends, at most `GESTURE_BLOCK_UPLOADS_PER_FRAME` (2)
  first uploads a frame. Blocks that leave the view are aborted (their worker is
  stopped); the 25 % prefetch ring waits for the settled view. While a gesture
  is still zooming in, a finer level waits too: the coarser level stays drawn,
  scaled up, and keeps loading the view. A coarser level loads at once, and a
  level change during a gesture uploads the new level hidden, within the same
  budget, then switches with no upload. Recently drawn blocks remain as hidden,
  non-pickable deck.gl layers (up to 48 inactive blocks), so cached levels
  switch without GPU uploads. `loadWhileMoving={false}` (or a browser asking to
  save data) keeps the settled-view rule: during a gesture only blocks already
  on the GPU show, and no request starts.

- Image box grids: `createRasterGridLayer` (`map-raster-grid.ts`) composes
  a pickable `TileLayer` into an existing deck.gl overlay. Supply XYZ
  `sourceZoom` (one level or `{ min, max }` saved bounds), `tileUrl`, explicit RGB/class `palette`, `cellPixels`, and
  `colorForValue`; optional outlines, hover/click callbacks and tile errors.
  By default it keeps one box per source pixel (`cellPixels=1`), original RGBA
  bytes and no outlines. `pngPixels.ts` decodes 8-bit RGBA PNG directly, avoiding
  canvas colour conversion and alpha rounding. Classification serves picking
  only; uncertain colours retain their original appearance. Set the same
  `opacity` as the source image to compare; nearest texture filtering on a
  source bitmap compares pixels without introducing interpolated edge colours.
  Larger boxes explicitly opt out of source preservation, infer one class per
  box from its interior, and keep mixed evidence uncertain. `rasterClassGrid.ts` owns classification,
  voting and shared global pixel edges. `GRID_NO_DATA` means transparent image
  evidence; a failed fetch has no verified class. Class labels are inferred
  display classes on the source Web Mercator grid; box size adds no
  source detail. Boxes never dissolve into larger shapes. A source range follows
  the same native tile selection as the source image; it does not resample one
  zoom into another. Requests stay within the viewport, with six requests at once
  and a cache cap of four tiles for original pixels, rising to 32 for larger boxes
  (visible tiles are retained). See Misc → Network (`/misc?tab=network`) for every raster band, automatic
  levels, fixed-level comparison, native CRTC/TELUS layers and shared tooltips.

- Native road lines: `MapLineLayer` accepts `sourceKey` for map-local source
  sharing, `sourceTolerance={0}` to disable GeoJSON tiling simplification, and
  `hoverHtml` for themed pointer-dismissed tooltips. Identical data references
  are indexed once; the final owner releases the source. Large CRTC road
  collections use this worker-tiled renderer with their original GeoJSON.
  The raster comparison mode does not alter native vector data.

- Satellite basemap: `IMAGERY_BASEMAPS` and `SatelliteImagery`
  (`map-satellite-imagery.tsx`) are the Map / Satellite choice the forestry
  visual-quality maps and the road-design plan share. Pass `IMAGERY_BASEMAPS` to
  `MapLayersControl`'s `basemaps` and render `<SatelliteImagery visible />`
  inside the map: Esri World Imagery as a raster layer under the basemap's
  first label layer (or below the page's own `beforeId`), capped at z18,
  re-added on `style.load`. Never a `styles` swap, which `setStyle`s away every
  layer a page added. `useStoredImageryBasemap(key)` remembers the choice in
  this browser. `MapBasemapControl` is the Basemap button for a map's
  `MapControls`, given its `choices`, the page's `value` and `onChange`, and any
  `overlays` to list under them: every page that offers a basemap uses it,
  never its own `MapLayersControl` of basemaps. Its list lies over whatever is beside a small map or
  tile (`OverTheEdge`, `over-the-edge.tsx`, in the browser's top layer) and moves up to stay in the
  window; a panel of `MapLayersControl` used directly takes `<OverTheEdge />` as a child for the same.
  `BASEMAP_CHOICES` adds None
  (`PLAIN_BASEMAP`, choice type `BasemapChoice`) to Map and Satellite: a plain
  background in each theme, given to the map as `styles={basemapStyles(value)}`
  (`undefined` for Map and Satellite, which keep the app's own map). None
  replaces the style, so offer it only on a map whose layers come back after a
  style load: the toolkit's layer components do, and a page's own `addLayer`
  calls do only when it adds them again, as the LiDAR maps do (`LidarMap`'s
  `onStyleReady`). A map that cannot take the style change draws None itself,
  as the road plan covers its basemap with a background layer
  (`PLANE_BACKGROUND`); otherwise pass `IMAGERY_BASEMAPS`. Users: the LiDAR
  maps and the LiDAR road restoration map, the road-design plan and the
  visual-quality road view. The road-design and visual-quality plans and the
  LiDAR maps list their basemap in their Layers pane (`BaseMapGroup`, below).
  `TOPO_BASEMAPS` adds Topographic (`TOPO_BASEMAP`, Esri World Topographic Map,
  choice type `BasemapWithTopo`) to Map and Satellite, drawn by
  `<TopoImagery visible />`. Its names and roads are in the tiles, so it covers
  the whole map: on a map whose layers keep their order through `layerOrder`
  give it `layerOrder={0}` (the B.C. air dashboard and BCTS sales maps);
  otherwise render it before every layer of the page's and keep it mounted (the
  Nechako portal map). A choice whose label is a picture and whose value is not
  a word gives its `name` for the Base map row (`Basemap: Topographic`).

- Drawing and measuring on a map: `src/lib/geo/mapSketch.ts` holds the rules
  (DOM-free, unit-tested) and `map-sketch.tsx` the map side, lifted from
  `/dev/interact`. A polygon closes on a click on its first point (within
  18 px), a double-click or Finish once it has three points; a line finishes on
  a double-click or Finish; a circle takes its centre, then its edge. Vertices
  are numbered markers, a dashed rubber band runs to the pointer (and back to
  the first point once a polygon can close), Undo/Redo take points back.
  - **Measure tool.** `useMapSketch()` keeps the sketch; render
    `<MapSketch sketch />` inside the map and `MapMeasurePanel` (a
    `MapToolPanel`: Distance / Area / Circle, the values, Undo / Redo / Finish)
    where the page's tool cards go. `MapMeasureControl` is a Measure button for
    `MapControls`; `useMeasureKeys` gives Escape, Backspace and Enter.
    `/dev/interact` keeps its phone sheets through `MapMeasureOverlay`.
  - **Measuring in a 3D scene.** The same card and the same rules take places of any kind: `useSketch`
    (`use-sketch.ts`) keeps a sketch of XYZ points, and `MeasurePanel` shows it with a `MeasureKind`, which holds
    the shapes, hints, values and help. The point cloud explorer measures distance, area, height and angle this
    way (`src/pages/dev-lidar/explorer/tools/measure.ts`). `height` ends at two points and `angle` at three.
    Do not build another measure card.
  - **Drawing a polygon the page keeps** (a block, an avoidance area, a
    retention patch): keep the draft in the page and render
    `<MapSketchDraft shape="polygon" points onAdd onFinish />`, which captures
    the clicks and tracks the pointer itself so the page's other layers do not
    re-render on every move. `onFinish` is the page's own Finish (parse the
    ring with `sketchPolygon`, commit, clear the draft). Where the page's own
    click handler must keep placing points (the road plan, so a pick or a note
    can still take the click), use `MapSketchLayers capture={false}` to draw it
    and close with `nearFirstVertex` / `canFinishSketch` in that handler.
  - While a sketch is drawing, the page's own click actions stand aside
    (selecting, adopting, inspecting, moving the road view): a vertex click must
    do nothing else. Read areas with `sketchStats` and print them with
    `formatSketchArea` / `formatSketchDistance`.
  - Every sketch can be drawn without a pointer (`MapKeyboardPlacement`, in
    `map-sketch.tsx`; `MapSketchLayers` mounts it while it captures, and a
    one-click point tool mounts it itself, as the visual-quality page's
    `MapDrawCapture` does): with the map focused, a cross marks its centre, the
    arrow keys move the map under it, Enter or Space places the point there,
    Backspace takes the last one back (`onRemoveLast`) and Shift + Enter
    finishes. A tool started from the keyboard hands focus to the map. Escape
    stays the page's cancel.

- Tool cards: `MapToolPanel` (`map-tool-panel.tsx`) is the card a map tool shows while it
  is in hand (pegging, extending, sketching, measuring a point). It floats over the map, so
  starting a tool moves nothing: a header with the tool's name, its explanation behind an (i)
  (`help`) and a close button naming its key; an optional one-line `hint` (what to click); the
  tool's fields and readouts (`ReadoutGrid`) as children; a `status` line; and `actions` in a
  footer with the primary action last. Don't put a tool's live state in a banner above the map
  or repeat it in a sidebar with a second Finish button. The host positions the card. On a short
  map (a phone held sideways) pass `compact`: the actions join the header row and the hint becomes
  the title's tooltip, so the card leaves the map free to tap.
  On a page inside `MapSectionLayout`, use `MapToolCard` (`map-tool-card.tsx`): the same props give
  that panel on a desktop (`placeClassName` places it) and, on a phone, a sheet in the mobile sheet
  stack (`sheet`: its `id`, opening `height`, `fullHeight`, a `key` for each new result, and a `title`
  that says the result, since that is all a folded sheet shows). Mount `useClearOfSheets(target)`
  (`src/components/map/useClearOfSheets.ts`) inside the page's `<Map>` with it: a sheet that opens
  slides the ground up into the part still showing, and the place the tool is about is never left
  under it. `/dev/relief-lens` is the reference.
  A panel whose state must outlive the place that shows it (a dialog pane mounted only while
  open) renders once through `MovableContent` (`movable-content.tsx`) and is moved into the
  pane's slot, rather than mounted in the pane.
  A piece of a page that is also edited somewhere else (a sidebar section inside a dialog) is a
  `Projectable` with an `id`, and the other place mounts a `ProjectionSlot` with the same id: the
  piece's DOM moves into the slot while one is mounted and goes home when it unmounts. It is
  rendered once, so both places show the same controls with the same state, and it keeps its
  React parents (context, handlers) wherever it is shown. Never render a second copy of a form
  to edit it in a dialog. `useProjectableMounted(id)` tells the other place whether the piece
  is on the page, so it can fall back to a link; `away` is what the home shows meanwhile; and
  `useProjected()` lets the piece adapt (`ToolSection` is held open while shown on its own). One
  slot an id at a time. A control in a projected piece that needs the map behind a dialog is the
  page's to handle: the visual-quality page closes Save & export when a drawing starts. Both
  need a DOM, so their rules are covered by e2e, not unit tests.
  A tool started from the map's control stack is a `MapToolToggle` (`map-tool-toggle.tsx`,
  the button `MapMeasureControl` is built on): pressed while its card is open, with `on` for
  an effect that stays on the map after the card closes.
  A stack of tools that can outgrow a short map (a phone on its side, a short window, an open
  legend) goes in `MapControlOverflow` (`map-control-overflow.tsx`, rule in the DOM-free
  `mapControlOverflow.ts`) inside `MapControls` with `showZoom={false}` and
  `className="items-end"`: it measures the room above the bottom-right chrome (the sheet, the
  attribution, the legend, read from the same variables they stack on and from where the legend
  is drawn), keeps the highest-`priority` tools in the stack and folds the rest into a
  _More map tools_ menu under the same names. A control with no `menu` row (Layers) never folds;
  when even it and More do not fit, the stack takes a second column towards the map's middle.
  Its `zoom` draws the zoom pair as one of its items, so a touch screen, which pinches, can
  fold it first. The visual-quality plan is the reference.
- Map icon buttons use the app's `MapControls` from `@/components/ui/map`. With a mouse they
  measure 32 px on a single map and 28 px in a comparison. With touch they measure 36 px and
  32 px respectively, with separate 44 px tap targets at every screen width. Layers settings
  and menu rows keep their own layout. The app counts each visible map with controls once,
  even with several toolbars. Fullscreen counts only maps inside the fullscreen element.
  Use `comparison` when a single stack drives multiple panes with their own controls off.
  Buttons for a picture that is not a map (a 3D model, a drawn province) and a page's own column of
  map tools are `MapControlStack`, `MapControlGroup` and `MapControlItem` (`map-control-button.tsx`):
  a named stack in the top-right corner, one group per kind of tool, each button an icon with a
  `label` and, for a switch, `pressed`. `MapControlButton` is a group of one. The corridor maps, mine
  models and energy screening use them.
  For a custom camera strip outside the map context, put `map-pane-controls` on the flex or grid
  row of icon buttons. Add `map-pane-controls--comparison` when it drives multiple views. Keep
  text buttons, menus and form fields outside the row and leave room for taps at its edges.
  In a desktop workspace a map with many tools can lay them along its top-left edge instead,
  as the road designer's plan does: `MapToolbar` and `MapToolbarGroup` (`map-toolbar.tsx`),
  rendered after the map in the element that holds it, wrap into rows and publish
  `--map-toolbar-bottom`, so a top-left card passes `BELOW_MAP_TOOLBAR` in its `className` to
  start under the strip. The right-hand column then keeps the compass, zoom and Layers, and the
  legend sits flush in its corner. On a phone keep the tools in the folding stack. The
  visual-quality plan does both (`phone` picks which).
- Overlays: `MapOverlay` (`position`). Pass `clearChrome` rather than writing
  your own `calc(…)` offsets: it keeps clear of the phone toolbar above, the
  bottom sheet, safe area and timeline below, and the corner controls and
  legend. A `className` inset still overrides it.
- Playback: `PlaybackControls` steps through frames; `mode="continuous"` seeks a
  position the page's own animation loop advances (metres along a road), with
  `skip`/`skipLabel` steps, `canPlay`, `valueLabel` and an `actions` slot. `playLabel`,
  `pauseLabel` and `skipNames` name the buttons for what they move ("Play years", "Previous year"),
  as the Corridor's year timelines do. The
  visual-quality road view is the reference.
- Colours a person picks: `ColorField` (`value`/`onChange` with `null` for
  unset, `presets`, `presetDisplay="picker"` in a dense row, `size="sm"`). Unset
  is drawn striped, never as white. See **Colours, patterns and line styles**
  below; never an `<input type="color">` or a page's own picker.
- Scale: `MapScaleBar` (`map-controls.tsx`, `position`, `maxWidth`), a metric
  bar measured great-circle across the map's middle (so Mercator's stretch at
  our latitude, 1.7×, is not read off the zoom), in the app's theme. It hides
  itself on a map pitched past 60°. Any page reporting areas or distances
  should show one. A picture that is not a map takes `PictureScaleBar` (`map-scale-bar.tsx`): its
  `ref` is a function the scene calls with the metres in a pixel, each time it draws.
- Credits on such a picture: `PictureCredits` (`picture-credits.tsx`), with MapLibre's look and the
  same folding on a narrow picture.

- Legends: `MapLegendPanel` with `defaultCollapsed="mobile"` (or the same rule
  for a controlled legend: `useState(isMobileViewport)`), `LegendItem`,
  `MapGradientLegendItem`, `MapSteppedLegend`, `MapSizeLegend`.
  Keep a layer's colour ramp in one constant that both the layer and its
  legend read. Size the panel with its `width` prop (`sm`, `md`, `lg`, `fit`),
  not a `className` width, `100vw` or `md:` breakpoint: the widths follow the
  map rather than the viewport, and a collapsed panel shrinks to its title. `md`, the
  default, is as wide as its content between 12 and 18 rem, on phones too. Don't
  fix a width on the content either (`md:w-56`); it overflows the panel's
  padding. The panel has the bottom-right corner, and MapLibre's attribution sits on
  its row, to its left (`keepCreditsBesideLegend` in `map-credits-row.ts`, in every `Map` and
  `SharedMap`). Where there is no room beside it (a wide legend open on a small phone, credits
  opened there, a scale bar in the way) the panel sits on top of the attribution instead, so the
  credits are never covered. Do not set a legend's `bottom` or `right` yourself: the map
  publishes the attribution's height as `--map-bottom-right-controls-height` (0 while the
  credits are on the row) and the panel its footprint as `--map-legend-panel-visible-height`,
  and anything else in a bottom corner stacks above both. Zoom and compass stay
  top right on phones too, below the floating toolbar. The legend clears a
  mounted timeline by itself; `elevated` is deprecated and does nothing. Don't
  render a panel that only says its layers are off: drop it, unless its rows
  are the only way to turn those layers back on.
- A legend's title and chevron mark keyboard focus with a soft tint (`src/index.css`), not the
  browser's dark outline (the owner's choice, 24 December 2026). A click or tap marks nothing.
- One title a legend: section headings tell groups apart, so a legend with a
  single group has none ("Legend" over "Layers" is two titles for one list).
  Where the groups depend on what is switched on, pass their names to
  `legendHeading` (`@/lib/legendHeading`): it returns the panel's title, which is
  the lone group's name where that says more than "layers", and whether to draw
  the section headings.
- Run `npm run e2e -- tests/e2e/map-legends.spec.ts` to check expanded legends
  at 320, 926 and 1280 px, plus a 240 px touch case for Sewage. Add the URL
  that exercises a new legend or layout to the test. It compares `scrollWidth`
  with `clientWidth` on the panel and each scrolling list. A page can fit
  while a legend scrolls sideways.
  The panel positions itself relative to the map. A positioned wrapper with
  no size leaves it no room. Its scrolling body has `p-1` for focus rings, so
  even a row with `-m-2` can cause overflow. Keep the row and its focus ring
  inside the body and let long legends scroll vertically.
- For a grid with movable legends, use `LegendPlacementField` and `MapKey` from
  `src/components/ui/map-key.tsx`. Keep one placement for the grid. Use the same
  legend data on the map and in the sidebar and omit maps with no key. Supply
  `items` for discrete classes, including unknown values. `MapPaneLegend` places
  these inside a MapLibre map and collapses them on small panes. For a single
  continuous measure, pass the scale and `overlaySize` to `MapKey` inside the
  card. The linked atlases use this compact form with no extra panel title.
- For an individual map in a comparison grid, `MapGradientLegendItem variant="overlay"`
  places the ramp between its two endpoint labels and lets input pass through.
  Pick `overlaySize` from the card size (`sm`, `md`, or `lg`). Place the key
  inside the card and give it an accessible name with the metric and full
  limits. If the scale needs more ticks, `ticks` keeps them below the bar.
  Use `variant="bar"` to preview the same ramp in a labelled dataset row.
  See `src/maps/project-linked/LinkedGrid.tsx` and `DatasetDialog.tsx`.
- Timelines: `Timeline` (`src/components/ui/timeline.tsx`) adapts the
  toolkit's `MapTimeline` to the date props pages already pass. New pages can
  use `MapTimeline` with `buildTimelineBuckets`, `timelineBucketKey` and
  `timelineWindow` from `@pgmaps/geo-toolkit/calculations` directly, and filter
  their records with the same window the timeline highlights. It sizes itself
  from its own width, so don't wrap it in viewport breakpoints. With 12 or fewer
  buckets it turns into a compact picker and hides controls that do nothing at
  that length, so pass your full option lists and let it drop them.
- Our Tailwind utilities inside a map workspace: `postcss.config.js` gives each
  generated utility a second `.geo-toolkit`-prefixed selector
  (`scripts/postcss/workspace-utilities.js`). Without it the toolkit's scoped
  `.geo-toolkit .hidden` outweighs our `md:block` on our own markup inside a
  workspace, and responsive classes there silently stop working.
- Popup / floating detail content: `MapPopupCard` (`map-popup-card.tsx`) with
  `KeyValueRows` inside. Give a card's buttons as `footerActions`, never as
  hand-styled buttons in `actions`: the one action that changes something is
  `primary` (filled, its own row), and buttons that only open another view are
  equal outline buttons sharing a row, wrapping when the labels do not fit.
  The footer's rule reaches the card's edges inside `MapPopup`'s default
  padding. `actions` stays for a link or a text button under the content.
- A popup that can grow taller than a short map pane (long warnings, many
  rows) wraps its card in `MapPopupFit` (`map-popup-fit.tsx`, opt-in): the
  body scrolls once it reaches half the map's height less the popup's offset,
  instead of running off the map. `useMapPopupMaxHeight` gives that height
  for a popup laid out by hand. The road designer's culvert card uses it.
- `MapPopup`'s arrow is drawn by the toolkit's stylesheet (`.mapcn-popup` in
  `styles.css`) in the card's fill and border colour for all eight anchors.
  Do not restyle `.maplibregl-popup-tip` in a page: a popup with its own
  class (`hover-popup`, `editorial-feature-popup`) keeps MapLibre's triangle.
- Hover tooltips: `MapTooltipCard` (`map-tooltip-card.tsx`) for React content;
  `mapTooltipHtml({ title, subtitle, lines, rows, footer })` for layer `hoverHtml`
  and imperative MapLibre/deck.gl popups. Pass plain text; the helper escapes
  all content and skips empty rows (keeping zero). Both share the themed surface,
  padding, border, shadow and wrapping. `.mapcn-tooltip` removes MapLibre's own
  chrome, so bare HTML there has no card. `MarkerTooltip` uses this surface too.
  In a map that is a tile or a small panel, put `<HoverCardsOverTheEdge />` (`over-the-edge.tsx`) inside `<Map>`: the
  cards of its layers then lie over whatever is beside the map and stay in the window, where the tile would cut them off.
- Phone peek text: `mobilePeekTitle` / `mobilePeekSubtitle` on
  `MapSectionLayout`, parts separated with `·`.
- Icon markers: `MapIconButton` (`map-icon-button.tsx`) is the square button a
  `MapMarker` draws, with `tone` colours. Give it an SVG icon rather than a text
  glyph: a glyph's position comes from its font's metrics, so it does not centre,
  and it sizes the box to itself.

## Colours, patterns and line styles

One picker, and one set of fields for the look of a line or an area. Use them wherever a person
sets the look of **their own** content: a block, a note, an imported layer, a buffer, a ground
material, a drawn marker or path, the interface theme. Status colours, the block-sheet catalogue,
VIA figure presets, class-pass palettes and data ramps tied to a legend are fixed on purpose and
are never pickable.

- **`ColorField`** (`src/components/ui/color-field.tsx`, from the toolkit). The swatch opens the
  colour picker in a popover: a saturation and value plane and a hue rail drawn in Okhsv
  (perceptually even, so yellows do not crowd and blues do not sink), a hex box, pick-from-screen
  where the browser has an EyeDropper, the caller's `presets` and the colours picked on this page
  (_Recent_, in memory only). It works inside a modal dialog and inside another popover.
  - **`onChange` is the commit**: once when a drag ends, a key is let go, a hex is entered or a
    swatch is clicked. Save, write the project and take the undo step there. **`onPreview`** is
    every colour a drag passes through; pass it only where following the drag is cheap (a marker
    draft, the Appearance preview), never to write a project or mint a pattern image per frame.
  - `resettable={false}` for a colour that cannot be unset (a material's colour); otherwise the
    reset button returns `null`. To show a real default colour while still allowing a reset, pass
    `value={own ?? defaultColor}` and `resettable={own !== undefined}`.
  - Opacity is its own value, never an eight-digit hex: `opacity` with `onOpacityChange` adds an
    opacity rail. `swatch` draws something else in the button (a symbol), `swatchClassName` gives
    it a host's shape, `side` the preferred side.
  - `ColorPickerPanel` is the picker without the popover, for a panel that is already open.
- **`PatternField`** and **`LineDashField`** (`src/components/ui/symbol-style-fields.tsx`): a
  choice among swatches drawn by the sheet's own renderer, so a hatch reads as a hatch and a dash
  as a dash. Each takes `symbolFor(option)`, which must return the symbol the map draws for that
  option, so the picker cannot show a look the map does not.
- **`SymbolStyleEditor`** is the whole look of a layer, and **`SymbolField`** is the same behind
  a button that is the layer's own symbol, for a list row. What it offers follows the shape:
  - a point: colour, a shape from our own icon set (`POINT_ICONS`) and a size;
  - a line: colour, a line style or a typed dash (_Custom_: lengths in line widths; a dash a line
    cannot draw stays in the box, flagged), a width, and marks along the line (arrows, ticks, dots);
  - an area: all of a line's outline settings, a pattern, a pattern colour of its own, a fill
    opacity (the colour picker's rail) and _Outline only_.
  - `groundWidth` adds a width in metres for a host whose map draws lines to scale.
  - _Copy look_ and _Paste look_ move a look between layers (in memory, this page only); a paste
    keeps what the target's shape can show (`symbolStyleForShape`).
  - _Load QGIS style…_ reads a `.qml` file (`qmlStyle.ts`): the first symbol's first layer, with a
    note for everything it could not carry over. It never guesses silently.
- **`RampField`** (`src/components/ui/ramp-field.tsx`, from the toolkit) picks a colour ramp from a
  list that shows each as its gradient, grouped (low to high, either side of a middle, detail with
  no order). The list's footer holds _Reverse_ and, with `custom`, _+ New gradient_: the list
  gives way to an editor with a name, the gradient's colour stops on a bar (click the bar to add
  one, drag a stop to move it, drag it away or press Delete to remove it, and pick the selected
  stop's colour in the picker below), a preview of the ramp as the map uses it, and the colours as
  hex codes to type or paste. A saved gradient is listed under _Yours_ with a pencil to change or
  delete it; Escape leaves the editor before it closes the list. Pass
  `custom={{ ramps, onSave, onDelete }}` from the app's one store (`customRampStore`,
  `src/lib/customRamps.ts`, kept in this browser) so every ramp picker offers the same gradients.
  `onChange(id, colors)` hands back a custom ramp's anchors: keep them with the style (`rampColors`
  on a classed colour style), so it draws in a browser that has never seen the ramp.
  `GradientStopsEditor` is the stop bar on its own. The ramps are the toolkit's `COLOR_RAMPS`
  (`scales/colorRamps`), read from d3's schemes; ids are saved in styles. `/dev/data` is the
  reference use (`RAMP_OPTIONS` in `layerStyle.ts`, which keeps its original five ramps' colours).
- Classing a number column: `resolvePaletteScale` takes `quantile`, `equal-interval`,
  `natural-breaks` (Fisher–Jenks on every observation, thinned past 2,000), `standard-deviation`
  and `geometric-interval` (equal intervals stand in where the range reaches zero). All return
  interior boundaries; a value on a boundary is in the class above. Natural breaks alone may end
  on the maximum, when the top value is a class of its own.
- The model is `src/lib/mapSheet/symbolStyle.ts` (no DOM or network access): `SymbolStyle` holds
  only what the person set, `SymbolStyleDefaults` is the layer's look until then, and
  `styledLineSymbol` / `styledAreaSymbol` return an ordinary `SheetSymbol`. Draw it through
  `mapSymbols.ts` on the map (`keepSymbolImages` for pattern tiles) and `SheetSymbolSwatch` in a
  legend, as for any other sheet symbol. Read a saved style with `parseSymbolStyle`. The pattern
  and line-style ids are stored in project files: rename a label, never an id.
- **SDF patterns.** A one-colour pattern (a hatch, a grain) can be a signed distance field
  instead of a coloured tile: the toolkit's `sdfHatchPattern` and `sdfGrainPattern`
  (`@pgmaps/geo-toolkit/patterns`, `sdf-pattern.ts`, DOM-free) store each pixel's distance from the
  pattern's edge in alpha (192 on the edge, falling by 255 over `SDF_PATTERN_RADIUS_PX`), and a
  `MapStyleImage` with `sdf: true` handed to a fill's `fillPattern` is added with MapLibre's
  `sdf` option (stock since 6.8). The layer's `fill-color` then colours it, so a new colour needs
  no new image, and its edge stays sharp at any size the map shows the tile. `sdf` is part of the
  drawing: an image that changes it changes its `id`. A pattern of two or more colours, or one
  with a fill baked in (the sheet catalogue's), stays a coloured tile through `keepSymbolImages`,
  drawn at twice the screen's pixel ratio (`mapPatternPixelRatio`). MapLibre still scales either
  kind by whole zooms; neither follows the ground smoothly.
- GeoJSON properties cannot carry an array to a MapLibre style, so a data-driven dash travels by
  name and the layer `match`es it to a `line-dasharray`; a custom dash travels by a key the
  project's looks map back to its lengths (`referenceLineDash`, `ReferenceLayer.tsx`).
- A ground width is one exponential base-2 zoom interpolation (`referenceLineWidth`): exact for a
  width that doubles each zoom, and MapLibre takes `zoom` only at the top of an expression, so a
  pixel width shares it by being the same at both ends. Divide the metres by cos(latitude) first:
  Web Mercator stretches the ground 1.7× at Prince George, and an equator-referenced width draws
  a 12 m road as 7 m.
- E2E specs pick a colour with `pickColor` (`tests/e2e/color-field.ts`): `fill` on the labelled
  control does not apply to a swatch button. The swatch carries the colour in `data-color-value`.
- The reference uses are the road designer's Layers pane: a reference layer's look
  (`referenceStyles.ts`, `SymbolField`) and the cutblock buffer (`CutblockBufferField.tsx`).
- The colour maths is the toolkit's `scales/okhsv` and `scales/oklch` (`hexToOkhsv`, `okhsvToHex`,
  `okhsvSwatches` for a generated swatch grid, `hexToOklch`, `oklchToHex` with chroma-reducing
  gamut mapping). Okhsv follows Björn Ottosson's published method (MIT, `NOTICE-OKHSV.md` in the
  toolkit). The picker's layout is the toolkit's own; do not port a third-party picker's design
  into it without checking its licence.

### Raster file formats

- Wherever a person saves a raster, the GeoTIFF format is `RasterFormatField`
  (`src/components/ui/raster-format-field.tsx`) for the raster's kind (elevation, height, classes,
  values), with `useRasterFormatChoice(tool, kind)` keeping the choice in this browser. Each option
  shows its measured storage saving, save speed and whether it is exact; the recommended format
  comes first. Write the file through `writeGeoTiff` with `formatFor(kind, id)`. Guide:
  `docs/raster-file-formats.md`.

### Map style previews

- A dropdown that chooses how a printed map draws its features is `MapStyleField`
  (`src/components/ui/map-style-field.tsx`): each option carries a sample map of its style, so the
  styles are compared in the open list without choosing one, and the chosen style's sample sits
  under the field beside a key of its symbols (`SheetSymbolSwatch`). Never preview a style by
  rendering the real map or a capture of it.
- A sample is `styleSampleSvg` (`src/lib/mapSheet/styleSample.ts`, DOM-free): one made-up hillside
  with a block, an opening, private land and rock on the same contours and road every time, drawn
  by the sheet's own `areaSymbolOps` through `sheetSvg`. It is a few hundred bytes of SVG in an
  `<img>`, so a list of them costs nothing, and two styles differ in it exactly where they differ
  on a sheet. Give it the symbols the style **really** draws there (`StyleSampleSymbols`): a role
  the style leaves alone is left out, or drawn with the map's own symbol, never invented.
- A style list is built once (`mapStyleSamples.ts` on the visual-quality page): the choices are a
  fixed catalogue, and stable option objects keep the menu from re-rendering.
- `MapSheetSetup` shows the field when its `styles` carry a `sample`, and a plain list when they
  do not. In use: the VIA report's _Map style_ and the visual-quality block sheet's. The road
  designer's block sheet (_PGMaps symbols_ / _My saved styles_) and the road view's _Figure style_
  can adopt it by adding samples to their lists.

### Building footprints and decorative layers

[Urban studio](urban-studio.md) switches between `MapFillLayer` and
`MapExtrusionLayer` with the same data, string feature IDs, colour expressions
and selection. Supply heights above ground in metres, preserving unknowns in
the input. Use `interactive={false}` on background fills, circles and lines to
let drawing tools receive clicks. Turning off hover alone leaves clicks active.
Escape imported attributes with `mapTooltipHtml` in pointer cards.

`MapLabelLayer` shares the same `data` and `sourceKey` as a `MapLineLayer`
for street names or a `MapCircleLayer` for point labels. Native labels appear
in the exported map canvas. Styles with a glyphs URL need matching font stacks at the provider.

## Map essentials

Every map rendered through the application's `Map` (`src/components/ui/map.tsx`) or `SharedMap`
(`persistent-map.tsx`) gets `MapEssentials` (`map-essentials.tsx`) without asking:

- **Right-click menu** (`map-context-menu.tsx`; a long-press on touch): the point in the chosen
  coordinate format, the terrain elevation when the map has 3D terrain, _Copy coordinates_
  (`lat, lng`), _Copy as degrees, minutes, seconds_, _Copy as UTM (WGS 84)_, _What's here?_,
  _Centre map here_, the page's own actions, _Open in Google Maps_, the colour-vision preview
  and the keyboard shortcuts. MapLibre 6 already holds `contextmenu` back during a right-drag
  rotate, so the menu listens to the map's own event. It opens after every other handler and stays
  closed when one called `event.preventDefault()`: that is how a tool keeps right-click for itself
  (the road designer's peg tool undoes a point; the Explorer opens its neighbourhood report).
- **Page actions**: `useMapContextMenuActions([{ id, label, onSelect }])` inside the map adds
  entries after _Centre map here_, e.g. "Viewshed from here". Keep the array stable (`useMemo`).
  An entry that depends on what is under the pointer gives `at(point)`, read when the menu opens:
  it returns the label, description or disabled state for that point, or `null` to leave the
  entry out there (the visual quality plan's _Focus on <block>_).
- **Timber volume of an area…** (`src/components/forestry-volume/MapVolumeTool.tsx`): a forestry
  map renders `<MapVolumeTool />` inside its `<Map>` and gains this menu entry (and with `button`, a
  map button). The person draws a polygon; a card gives its VRI volume live from DataBC under a
  chosen utilization, and **Every source** opens the shape in `/dev/forestry/timber-volume`. On in
  road design, block planning, legal review and AVAST; guide `docs/forestry-timber-volume.md`.
- **What's here?** (`map-whats-here.tsx`, grouping in `src/lib/geo/whatsHere.ts`): every feature
  drawn within 4 px of the point, one section per layer name with fill/outline duplicates and
  hover/selection layers dropped, and the basemap's features folded at the end. A source counts as
  basemap by its tile host (Carto, OpenFreeMap, Esri…), so page data served from Pages, R2 or
  bcdatamapper is never folded away.
- **Status bar** (`map-status-bar.tsx`): pointer coordinate (click for the next format; the choice
  is remembered for every map, `map-coordinate-format.ts`), ground elevation from the map's own
  terrain (divided by the exaggeration; a readout at the drawn detail, never a survey value), zoom,
  and the bearing and pitch once turned or tilted. It is a MapLibre control in the bottom-left
  corner, so chrome that stacks on `--map-bottom-left-controls-height` stacks above it; give new
  bottom-left chrome that offset rather than a fixed `bottom-2`. It updates its text directly once a
  frame (no React state per pointer move), leaves phones out, and steps aside when the bottom-right
  corner (a long attribution, a narrow card map) would reach it.
- **Save as a web page** (`map-save-html.tsx`, `src/lib/mapHtml/`): the menu entry and the status bar's last button
  save the map as one HTML file with its layers, legend, cards and base map choice, which opens anywhere. What goes in,
  what never does and how to name layers for it: `docs/map-html.md`. A page with real values behind its picture (a
  canopy model, a point cloud) hands them over with `CarriedWithMap` (`map-carried.tsx`), so the saved page can read,
  compare and measure them; `useSaveHtmlOf(map)` serves a map outside the shared component. Off with `essentials={{ saveHtml: false }}`.
- **Camera keys** (`map-camera-keys.tsx`, `src/lib/geo/mapCameraKeys.ts`): N north up, U straight
  down, R back to the camera after the page's opening fit, ? the shortcut sheet. They act on the map
  under the pointer or holding focus, never while typing, in a dialog or menu, or with Ctrl, Cmd or
  Alt.
- **Colour-vision preview** (`color-vision-preview.tsx`, `src/lib/colorVision.ts`): protanopia,
  deuteranopia, tritanopia and greyscale as SVG filters on the root element, so legends and
  sidebars are simulated with the map. It lasts for the tab (sessionStorage) and shows a notice with
  _Turn off_. Choose it from the map menu or the Appearance dialog. Adapted from GeoLibre (MIT,
  `src/lib/NOTICE-GEOLIBRE.md`).

Switch parts off with `essentials={false}` or e.g. `essentials={{ statusBar: false }}`: a map that
owns its camera (a story, the visual-quality road view) or already prints a pointer readout (MMGIS)
does. A map with `controls={null}` is taken for an inset or figure and goes without unless it passes
`essentials`; a full map that draws its own controls renders `<MapMenu />` inside it for the right-click menu alone
(the corridor maps).

**Credits on a narrow map.** Whatever `essentials` says, the application's `Map` and `SharedMap` keep
MapLibre's compact attribution folded behind its ⓘ while the map is no wider than MapLibre's own
compact width (640 px; `keepAttributionFoldedWhenNarrow` in `map-attribution.ts`). MapLibre opens the
box on load and again as each credited source arrives, and folds it only on a drag: on a phone the
floodplain page's four licences covered a sixth of the map above the bottom sheet. The ⓘ opens the
credits and they then stay open. A wider map keeps MapLibre's look (open until the first drag); a map
that should fold at every width also calls `keepAttributionFolded` (the road plan, the LiDAR maps,
`WorkspaceMapControls`), and `attributionControl={false}` or `compact: false` are left alone. Keep a
layer's own credit to its data's names and their licences' short names, and name every licence in
full in the page's sources (`/dev/floodplains`' _Sources and licences_).

In a resizable workspace the licence text wraps at 26rem, including long links.
The road plan opts into `data-map-credits-popover` on its size container. The
compact button stays on the legend row while the full credits open above it
and scroll on short maps. A map with a bottom-left scale that must stay by
the readout sets `data-map-scale-pinned` on the layout root. The legend then
stacks above the credits whenever the scale needs the rest of the row.

`BasemapThumbnailLabel` (`basemap-thumbnail.tsx`) puts one tile over Prince George beside a
basemap's name in `MapLayersControl`; `IMAGERY_BASEMAPS` uses it. Pass it any XYZ template, or one
per theme.

## Swapping a tile layer without a blank

A raster tile layer whose _source_ changes (a timeline's release, a scenario, a year) hands over
through `useMapLayerHandoff` and `MapRasterHandoff` (`@/components/ui/map-raster-handoff`; the
toolkit's `map/map-raster-handoff.tsx`, rule in its DOM-free `map-layer-handoff.ts`), never by
remounting `MapRasterLayer` with a new `key`:
that removes the source, and the map shows nothing there until the new tiles arrive. The Wayback
timeline in the road designer is the first user. `docs/map-layer-loading.md` says when to use this
and when another pattern fits, and how to measure the result.

```tsx
const handoff = useMapLayerHandoff('road-wayback', release ? { key: release.id, value: release } : null)
// …inside the <Map>:
<MapRasterHandoff handoff={handoff} layer={(release) => ({ tiles: [release.tiles], maxZoom: 18 })} />
```

- The shown layer stays drawn until the requested one has its tiles for the current view (a tile of
  its own has landed and none is loading, or the map is idle). The two then swap in one frame:
  opacity changes on these layers have no transition.
- The incoming layer loads at opacity 0, so two layers are never drawn at once and a translucent
  layer does not read darker during the swap. Pass the layer's `opacity` to `MapRasterHandoff`,
  not in `layer`.
- At most two layers are mounted. A request made while one is loading replaces it (a timeline
  played faster than its tiles drops releases). Once the map has shown an old layer for the time
  limit (`LAYER_HANDOFF_TIME_LIMIT_MS`, 4 s, or `timeLimitMs`), newer requests wait, unmounted,
  until the loading one is shown, so playback still moves a whole release at a time. A layer
  still loading after its own time limit is shown as it stands.
- The layers alternate between two ids, the caller's own and `${id}-handoff`, and between two
  sources of the same ids. Code that moves or reads the layer uses `handoff.shownLayerId`;
  move only the shown one, because the incoming layer is invisible and moving both by one rule
  can move each above the other on every style change.
- While the next loads, the map shows the previous value (`handoff.shown`, `handoff.pending`) and
  both sources' credits appear. Where a legend, a readout or the sidebar follows the selection at
  once, add `<MapHandoffNote handoff={handoff}>…</MapHandoffNote>` inside the map: it says the map
  still shows the previous layer, only once the hand-off has lasted `HANDOFF_NOTE_DELAY_MS`
  (400 ms), and goes in the same frame as the swap. The CCISS page's original tiles use it.
- The request must stay non-null across the change. A page that clears its overlay while it checks
  or fetches something for the next choice switches the hand-off off and blanks the map as a
  remount did: hold the last good value until the next is known (`usePublishedTiles`'s
  `shownTileId`).
- A change of place in the stack is not a swap: change the layer's `beforeId`. `MapRasterLayer`
  and `MapTerrain` move the layer (`moveLayer`) and keep its tiles; `useReliefPlace`
  (`src/components/ui/map-regional-relief.tsx`) also puts a layer back when something else in the
  style has moved it since. `RegionalReliefLayer` there is the regional hill shading the road
  designer and the outdoors planner both draw: under the basemap's water on the plain map, over
  imagery and under the labels with Satellite on (`src/lib/mapReliefPlace.ts`, DOM-free). Nothing survives `setStyle`, which drops every source.
  `RegionalTerrain` in the same file is those tiles as 3D ground, capped at
  `REGIONAL_RELIEF_MAX_ZOOM` (about 20 m cells): the light terrain every LiDAR map offers from its
  Basemap panel (`LidarTerrain`). Give a map 3D ground through it rather than a source of its own.
- A changed `tiles` on a plain `MapRasterLayer` reloads in place too (`setTiles`), tile by tile, so
  two versions show side by side until the last arrives. Use that where a patchwork is harmless;
  a timeline or a data layer hands over.

## Settled map observation and HTML-marker clustering

`map-viewport.ts` exports `MapViewportSnapshot` (`bounds` in west/south/east/north
order, `zoom`, canvas `width` and `height`), `readMapViewport`,
`observeMapViewport`, `useObserveMapViewport` and `useMapViewport`.
The observer returns exact unsubscribe cleanup. Defaults are `load`, `moveend`,
`zoomend` and `resize`, with an initial publication only if the map is loaded.
Callers can override `events` and `initial`; hooks also accept `enabled` and a
`refreshKey` to republish for a changed filter or calculation configuration.
Callback changes do not create duplicate event subscriptions. Use this for
settled viewport calculations, while per-frame drawing stays on its specialized
map/canvas path.

`screen-point-clusters.ts` exports `clusterScreenPoints` and
`useScreenPointClusters` for projected HTML markers. Supply ID/coordinate
accessors, pixel radius, optional ascending priority, padding and ID prefix.
The pure helper accepts a projection and viewport; without projection it returns
singletons in input order. Both preserve original records in each cluster.
ER and specialist maps share this mechanism while retaining different marker
content, priority and expand/reveal actions. This differs from source-based
`MapClusterLayer` clustering.

Use existing toolkit `pointBounds`, `fitMapToPoints` and `geometryBounds` for
fitting where appropriate, passing each app's own padding/span/zoom policy.

## View windows

A layer that draws one image per view, or reads one bounding box per view, follows the map
through `useViewWindow` (`@/components/ui/map-view-window`; the toolkit's `map/use-view-window.ts`)
over the DOM-free rule in its `map/view-window.ts`, as established map libraries do (OpenLayers' `ImageWMS`, Leaflet's
`GridLayer`). The Sentinel-2 plan layer is the first user (`useSentinelViewWindow`). `docs/map-layer-loading.md`
says when to use this and when another pattern fits, and how to measure the result.

- **Keep what is drawn.** Nothing is removed because the camera moves. The picture stays at its own
  corners until the next one is ready, then swaps in place (`MapImageLayer` swaps through
  `ImageSource.updateImage`, which keeps the old texture until the new image has decoded). Hand the
  map the URL and the corners as one pair, never a new URL on old corners or the reverse.
- **Overscan.** The window is the view grown by `overscan` (1.5 by default) and optionally snapped
  outward to a degree grid, so small pans read nothing. A window is kept while the view stays
  inside it at the same resolution `level` (the caller's: a zoom, a pixel size).
- **Request during the move.** When the view comes within `edgeShare` of its size of the window's
  edge, or leaves it, the next window is published while the map still moves, at most every
  `throttleMs` (250 ms), and checked once more `settleMs` (100 ms) after it stops.
- **Abort the superseded.** A new window replaces the old one in the caller's effect dependencies;
  its cleanup aborts the reads the old one started.
- **Paused** below `minZoom`: the hook keeps the window and reports `paused`, a stated state the
  layer may hide for, never a movement.

The hook re-renders only when the window, `paused` or `moving` changes. The window object stays the
same while it serves, so it can go straight into effect dependencies. Figures read over the window
cover more than the visible map: say so where they are shown.

**Features read by box** (a WFS or ArcGIS layer) use `useViewWindowRead`
(`src/components/ui/map-view-read.ts`) over it: give it a `read(window, signal)` and it returns the
last answer (`data`), kept while the next window is read and after a failed read (`error`), with
`loading` and `belowMinZoom` for the layer's status line. A `readKey` (a species, a year) reads the
window again and drops the old answer. The outdoors planner's layers are its users.
A response body from such a service is read through `readBoundedText` (`src/lib/boundedText.ts`),
which refuses an answer past its byte limit rather than drawing part of it; the road designer's
live BC reads share it.

## Raster data sources

A page that offers raster data (canopy height, biomass, forest loss, land cover, a person's own)
uses the shared pieces in `src/components/raster-data/` over the source catalogue in
`src/lib/rasterSources/` ([Raster data sources](raster-sources.md)): `RasterSourcePicker` (sources by
theme, years, the ones that cannot be read with why, **Add your own**), `RasterViewLayer` with
`useRasterView` (read by view window, drawn at the window's corners), and `RasterSaveSection` (Save for
GIS over the host's areas, the view or a drawn area). A field of readings where the shape matters more
than any class, such as magnetics, uses `useField`, `FieldLayer` and `FieldControls`
([Geophysics rasters](geophysics-rasters.md)). Never write a reader or a picker for one dataset:
add a source file, or an access kind to `read.ts` when a new kind of host needs one.

## Imagery by date

A map that steps through imagery by date uses `ImageryTimeline` (`src/components/ui/imagery-timeline.tsx`)
over a feed from `src/lib/imageryFeeds/`, never a page's own date picker or timeline. `useImageryTimeline`
holds the feed's dates and what it can say about the map centre, `useImageryFrameHandoffs` and
`ImageryFrameLayers` draw the chosen date with a hand-off, and `ImageryTimeline` is the strip.
`docs/imagery-feeds.md` is the feed contract and the recipe for adding a source.

## Touch

`touch:` is a Tailwind variant for `(pointer: coarse)`. Use it to grow hit
areas on phones and tablets (`touch:min-h-10`, `touch:p-2`) without changing
the mouse layout. The shared controls above already do.

A control's accessible name starts with the words it shows, so a speech user
can say what they see (WCAG 2.5.3): a row named by its own content rather than
an `aria-label` that drops its subtitle, a tab named by its label with its
step and state in `aria-describedby`. `InfoTip`'s (i) keeps a 20 px icon with a
44 px touch area.

## Helpers (`src/lib/`)

- `format.ts`: `formatNumber`, `formatCurrency`, `formatCompactCurrency`,
  `formatPercent`, `formatDate`, `formatMonthYear`, `formatBytes`,
  `formatArea` (m²/ha), `formatSquareKm`, `formatLength`, `MONTH_NAMES`,
  `MONTH_SHORT_NAMES`. Pass `DEFAULT_LOCALE` to any direct `toLocaleString`.
- `color.ts`: `hexToRgba`, `readableTextColor`, `colorForKey`.
- `download.ts`: `downloadBlob`, `downloadText`.
- `svgToPdf.ts`: an SVG a page already draws, into a PDF as vectors (svg2pdf.js): `svgToPdfBlob` for a
  one-page PDF at the SVG's size, `drawSvgOnPdf` to place one on a page of a larger PDF, and the
  preparation both need (`prepareSvgTextForPdf`: text folded to WinAnsi Helvetica and weights made
  normal or bold, attributes and inline styles alike; `prepareNestedSvgsForPdf`: a nested `<svg>`
  sized by its attributes, not a copied `width: 100%`). The plot book, the brand logo and the
  water-temperature chart use it; never rasterize a chart that is already SVG to put it in a PDF.
- `jsonGuards.ts`: `object`, `strictObject`, `text`, `bool`, `int`, `oneOf`, `list`,
  `optional`, `distinct` for parsing served configuration or browser storage by hand. Each throws
  an Error naming the field; there is no schema library in the browser bundle.

## Shared application behavior

- `src/hooks/useFetchData.ts`: static JSON loading, optional/fallback URLs,
  in-flight deduplication and retry. Cached transform exceptions become error
  state just like asynchronous failures. Repeated retry attempts rerun, and a
  superseded request cannot refill a retry-invalidated cache. Keep source
  validation in transforms and preserve development-only dataset gating.
- `src/features/walkability/WalkabilityFactorControls.tsx`: factor rows and report
  options shared by MISC and Index Lab. The factor catalog, dropped-term rules,
  direct-control and reset policies stay with the walkability feature.
- `src/maps/nechako/data/usePortalWorkspace.ts`: the two portal interfaces share
  session-bound workspace lifetime and local-vector styling. Navigation and
  source/session transports remain domain-owned.
- `src/pages/dev-lidar/coloredVertexLayer.ts`: mesh/point GPU lifetime is shared;
  source vertices, shading and shader/draw-mode choices stay with each tool.
- `PaginationControls` takes optional `previousLabel`, `nextLabel` and
  `formatPage(page, pageCount)` for existing preview/table conventions. Page
  indexes are zero-based; the caller owns the page size and current-page bounds.

See [implementation coverage](shared-component-implementation.md) for the
completed audit migrations and verification record.

## Story diagrams and editorial reading

`RadialHierarchy` and `CategoryDotDiagram` in `src/components/ui/diagrams` take
structured data, category colors, a selected category and an `onSelect`
callback. They do not fetch data or control a map. The hierarchy includes a
keyboard-operable nested list; dots preserve authored normalized coordinates
and label measured versus illustrative input. Layout and sample selection live
in `src/lib/diagrams/storyDiagrams.ts`.

`EditorialShell` is shared by native and imported stories and owns project
navigation, viewport measurement and chapter navigation. See the
[native editorial contract](native-editorial-stories.md) for JSON invocation.

## Chart axis titles

`ChartAxisTitles` (`src/components/ui/chart-axis-titles.tsx`) puts a chart's axis titles on rows of their own, the
vertical axis' (and a second axis') above the plot and the horizontal one's below, where a long field name wraps
instead of running into the tick labels. Use it round a chart in place of the chart library's own axis label.

## Chart dashboards

A dashboard fills the window on a desktop: no page scroll, every panel on screen, and only a list or table inside its
own pane scrolls. `src/components/ui/dashboard-workspace.tsx` is that frame, built on the road tool's tiled workspace.
Do not lay panels out in a scrolling grid of fixed-height cards.

- `DashboardFrame` is the page: window height from `DASHBOARD_QUERY` (1024 px), stacked and scrolling below it, and the
  full-screen look. `lg:min-h-*` in `className` is the height under which a short window scrolls. A page with one
  arrangement puts a `ResizableSplit` in it (`/dev/forestry/bcts-sales`, `/dev/gov/air`).
- `TabbedDashboard` adds one header card shared by several views: `tabs`, an `aside` (the source and its date) and the
  full-screen button. Each view is a `DashboardPanel`, and puts its own controls in that header with
  `DashboardActions`, so no view spends a second row on a toolbar.
- `DashboardWorkspace` tiles a view with `TiledWorkspace` columns. `useDashboardLayout(config)` keeps the preset, saved
  layouts and hidden panes; `DashboardLayoutPicker` is the road tool's preset and panel picker for the header.
  `alsoHidden` leaves out a pane the view has nothing for yet, such as a record before one is chosen, without changing
  the person's layout; the map beside it stays mounted.
- A column with `direction: 'row'` lays its panes side by side and may change while open without remounting them.
  `DashboardRow` puts two panes side by side inside one pane of a column. `DashboardActions` takes the `width` its
  controls need on one line, and gives them their own row where the tabs leave less.
- `TilePane` frames each panel. `aside` is a few muted words (unit, count), `menuActions` and `help` the entries and the
  explanation in its three-dots popover (every `FullscreenPanel` from `@/components/ui/fullscreen-panel` has it). Give panels that answer the same question one pane and a
  `SegmentedControl` heading rather than a pane each.
- `TileViewPane` (`tile-view-pane.tsx`) is that pane for several related views: a segmented control in the title bar, or
  a dropdown where the pane is too narrow. Keep the choice with `useTileView`.
- `PrintSheet` (`print-sheet.tsx`) is what Print makes of a screen of panes, which would otherwise print clipped: it
  draws its children as an ordinary light document while the browser prints. `usePrinting` lets a table lay itself out
  whole.
- `CartesianChart` without `height` fills its pane. With `horizontal` and `minRowHeight` it draws the leading bars that
  fit and says how many it left out. GraphKit draws nothing under 80 px, so give a chart pane a `min` of about 150.
- `StatGroup`'s inline row is a size container, so in a header it needs a width (`w-60 shrink-0`).

`/dev/bcer` is the reference (`docs/bcer-explorer.md`), and `/dev/water-temperature` uses the same set.

Use toolkit `/ui` exports `DashboardToolbar` for a compact title/control row,
`RangeControls` for controlled date/numeric input fields and host-defined presets,
and `SeriesLegend` / `SelectedSeriesList` for stable series colors and visibility.
`DashboardToolbar` observes its own container width (default inline threshold
1000px); narrower containers wrap controls. Selection and color assignment remain
host-owned. Hiding a series and removing its selection have separate callbacks.

Use `/visualizations/react` for `TimeSeriesChart` (linked numeric brush/drag
range), `LineBandChart` (lines and supplied bounds), and `ScatterPlot` (high-DPI
canvas, point hover and local XY zoom). `ChartViewport` measures a host-defined
height slot. `XYPlot` also supports controlled zoom and supplied plot insets for
custom renderers. Axis units, tooltip content, calendars and calculations belong
to the host. See the toolkit API guide and independent consumer's `/charts` page.

A dashboard that rebuilds a government viewer (the BCTS schedule, the B.C.
air-quality maps) uses the same set: `DashboardToolbar` across the top, a
`ResizableSplit` of list, map and side panel, `SelectableBarChart` as the linked
filter (`orientation="horizontal"` in a side panel), `useMapTable` for the table
and CSV, and `DashboardMapTools` (`src/components/map/DashboardMapTools.tsx`) for
the map's Layers card, session bookmarks, fit button and table button: hand it
the layer switches and basemaps, never a copy of the bar. Readings in published
classes use `PeriodStrip` for an observation and its forecasts, `ScaleLegend`
with `binLabel` and `marker` for the class scale, `TimeSeriesChart` `references`
for objectives and `TimelineColumnChart` for an hourly index with missing hours
hatched. `/dev/gov/air` is the worked example (`docs/gov-air-dashboard.md`).

## Scrollbars

The application has one scrollbar, installed once in `src/main.tsx`
(`installOverlayScrollbars`, `src/lib/overlayScrollbars/install.ts`). It hides
every native scrollbar and draws a thumb over the edge of the scroller in use,
so no scroller reserves a strip for a bar and content keeps one width whether or
not it scrolls. It covers sidebars, dialogs, lists, tables, menus, text areas
and the page itself, in the application's code and the toolkit's alike, on both
axes: a new `overflow-y-auto` or `overflow-x-auto` anywhere gets it with nothing
to mount, import or opt into. A scroller stays the browser's own (wheel, keys,
touch, `scrollTo`, sticky children, virtual lists); only the bar is drawn here.

| To change                                                             | Where                                                                                                                                                                                                        |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| How it looks (thickness, colour, radius, fade)                        | `.overlay-scrollbar` in `src/index.css`. Its colours are the theme's foreground at low strength, so every theme and both modes follow. The track's thickness is also `TRACK_PX` in `install.ts`: change both |
| How it behaves (when it shows, how long it lingers, paging, dragging) | `src/lib/overlayScrollbars/install.ts`                                                                                                                                                                       |
| Thumb size and position arithmetic                                    | `geometry.ts` beside it (DOM-free, unit tested)                                                                                                                                                              |

Behaviour: the thumb shows while the pointer is in a scroller (the nearest one
under it, as the system's own does) or the reader scrolls it by wheel or
keyboard, lingers `LINGER_MS` after a scroll, drags, and a press on the track
pages toward it. A list that scrolls itself somewhere else raises no bar. A
press on a bar never counts as a press outside a dialog or a menu. A touch-only
device keeps its own overlay scrollbars (`(any-pointer: fine)` decides), and
nothing is drawn in print.

While a bar shows, it follows its scroller every frame, so that loop writes to
the DOM only what has changed. Setting `hidden` to `true` again is a mutation
each time. At 60 a second it kept the lesson player, which watches the page for
changes, from ever placing its card (9 December 2026: the terrain lesson's
Finish button stayed below the screen).

Three ways out, all in CSS or markup:

- A scroller that shows **no bar on purpose** (a tab strip, the ribbon's band, a
  map popup) sets `--overlay-scrollbar: none`, or carries Tailwind's
  `[scrollbar-width:none]`, which the stylesheet reads as the same. The property
  does not inherit, so scrollers inside it keep their bars.
- A panel that **closes when the pointer leaves it** (the map's Layers panel) sets `--overlay-scrollbar: passive`: the
  bar is drawn outside the panel, so one that took the pointer would close it. It shows, and wheel and keys scroll.
- An element that must keep the **browser's own** scrollbar carries
  `data-native-scrollbar` (it and everything in it). None does today.

An `<iframe>` is its own document (the PDF preview, another engine's page) and
keeps whatever scrollbars it has. `tests/e2e` asserts `scrollbar-width: none` on
a scroller rather than a reserved gutter.

## Measured sizes

A component that keeps an element's size in React state, to draw at it or
change its layout by it, measures through one of these hooks rather than its own
`ResizeObserver`. An observer that only writes a CSS variable or places an
overlay (the plan's toolbar height, the status bar's fit) needs no state and
stays as it is; so, for now, do `MapCard` and `MapFeatureTable`, whose measured
element remounts or is found from the panel, which a ref read on mount does not
follow.

| Need                                                                                        | Use                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Draw at an element's width or height (a chart, a canvas, an image viewer, a grid's columns) | `useElementSize(ref)` (`src/hooks/useElementSize.ts`). Measured before the first paint, no re-render for an unchanged size, and a hidden element (0 × 0) keeps its last size. `box: 'content'` measures inside the padding; `initial` is the size before the first measurement; `accept` narrows which measurements count (a viewer that needs an area keeps the last one with both sides); `immediate` re-renders inside the resize, for a drawing that must never show a stretched frame. Pass the element itself for one the page does not render, such as a map's container |
| Fold, wrap or hide something below a size                                                   | `useSizeFold(size, { foldBelow, unfoldFrom })` (`src/hooks/useSizeFold.ts`) on top of `useElementSize`                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Edge arrows or fades on a sideways strip                                                    | `useScrollEdges(ref, selector?)` (`src/hooks/useScrollEdges.ts`). It follows scrolling, the strip's size and each child's, in reading order (`previous`, `next`)                                                                                                                                                                                                                                                                                                                                                                                                                |
| A vertical wheel scrolling a sideways strip                                                 | `useHorizontalWheel(ref, selector?)` (`src/components/ui/horizontal-scroll.ts`), a non-passive listener: React's `onWheel` is passive, so a `preventDefault` there is ignored and the page scrolls with the strip. It leaves trackpad swipes, Ctrl + wheel and fields in the strip to the browser, and gives the wheel back to the page at either end                                                                                                                                                                                                                           |

**A switch must not undo itself.** A layout that changes at a measured size
almost always changes that size: a chart that folds its readouts away gives the
panel back its grip reserve (`data-axis-at-bottom`, `panel-corner.css`) and
reads 16 px taller, which unfolds it, which shrinks it again, every frame, with
nothing reported. So a fold takes `useSizeFold` with `unfoldFrom` above
`foldBelow` by more than anything the fold gives back or takes (the road
designer's charts fold below 260 px and unfold from 284 px; the road view's
controls fold below 640 px of map and unfold from 656 px). A switch that cannot
change the measured box (a map container's width, an overlay's) still takes a
small gap, so a pane dragged across the line does not flicker. A CSS container
query that changes its own container's size has the same loop; keep such rules
to what sits inside the container.

`useElementSize` and `useSizeFold` live in the toolkit (`@pgmaps/geo-toolkit/ui`,
its API.md, **Measured sizes and folds**); `src/hooks/useElementSize.ts` and
`useSizeFold.ts` re-export them, so PG Maps and the toolkit share one
implementation. The toolkit's own `MapTimeline` densities, `DashboardToolbar`,
`SizedChart` and `ChartViewport` (`immediate`, re-rendering inside the resize)
measure through them too.

### Interactive planning reports

Use [PlanningReportDesigner](forestry-report-designer.md#reuse-in-a-new-page) in a page's existing export dialog for typed data, filtering, pivot charts, reusable presets and document downloads. GeoToolkit also exports the individual query, pivot, chart and table controls. The host supplies domain-specific fields and navigation.
