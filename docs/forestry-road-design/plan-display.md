# Plan display: classes, configurations, shading and labels

**View → Map layers → Plan display** (registry command `planDisplay`) sets how the plan draws the
project's designed roads: which class each road belongs to, what each road component looks like on
the selected road and on the others, how the footprint is shaded and how the plan's labels read. It
follows the display-style model of RoadEng V12's plan window (display classes, component styles in a
selected and non-selected state, named configurations) as described in the November 2026 audit of
that window; it is written from that description, not from any RoadEng file.

A plan display is **drawing only**. It never changes a road, a section, a quantity, a cost, a Review
row or a warning, and a class never says what a road is: standards, `mappedRoad` and stream classes
stay where they are. Nothing calculated reads it.

Code: `planDisplay.ts` (the model, the resolver, edits and the parser), `planDisplayFeatures.ts`
(geometry from the road analysis and the styled features), `planDisplaySheet.ts` (the plot book's
drawing), `PlanDisplayDialog.tsx` (the editor) and `PlanView.tsx` (the live plan). The first three
are DOM-free.

## The model

`RoadProject.planDisplay` (`PlanDisplaySettings`) holds:

- **Classes** (`classes`): a name and the roads in it (`alignmentIds`). A road is in one class or
  none. The list's order is the draw order: the first class draws on top. Moving a road between
  classes does not touch the road, so no analysis runs again.
- **Configurations** (`configurations`): a name, and everything else optional: the looks of each
  component in each state (`styles`), each class's own looks, label switch and label format
  (`classStyles`), code lines (`codeLines`), the label format (`labels`) and the shading (`shading`).
- **The configuration the plan draws** (`activeId`). Absent, or an id the project no longer has,
  draws **PGMaps default** (`BUILT_IN_CONFIGURATION`), which is never stored.

A look is the shared `SymbolStyle` with `visible`. A stored look keeps only what the person set and
what its component can draw (`drawnLook`, `planDisplayLook.ts`, by the component's `look` kind):

| Kind    | Components                                              | Drawn                                                                       |
| ------- | ------------------------------------------------------- | --------------------------------------------------------------------------- |
| `line`  | centreline, road edges, slope stakes, clearing, ditches | colour, line style, width in points or metres on the ground, marks, opacity |
| `area`  | formation, cut, fill                                    | colour, opacity, pattern (with its colour)                                  |
| `plain` | station ticks, culverts, the shading switch             | colour, line style, width in points, opacity                                |

An area's outline is not drawn (the plan draws none) and is not kept. The dialog says so.

The settings are parsed by hand (`parsePlanDisplay`) when a project opens; an unknown component,
mode or attribute is refused with its reason. A project without `planDisplay` reads, saves and draws
exactly as before.

## Resolving a look

`resolveComponent(configuration, classId, state, component)` reads, in order, each value left out
inheriting from the one before:

1. PGMaps' built-in look for the state (`BUILT_IN_STYLES`);
2. the configuration's look for the state;
3. the road's class's look for the state in that configuration.

`sources` says where each value came from. The built-in looks are the plan's old pixel widths in
points (`PX_PER_PT`), so **PGMaps default draws the plan exactly as it was**: on the selected road a
4 px amber centreline, 1.2 px edges, the pale formation, cut/fill shading by interval, the clearing
limit, ditch bottoms, station ticks and culverts; on other roads only the centreline, 2.5 px, in the
road's own colour. Slope stakes are off in both states until a configuration turns them on.

Warnings are never styled away: on the selected road the stretches over the grade limit stay red and
those without terrain stay grey whatever colour the centreline takes, even when the centreline is
hidden, and a culvert with warnings stays red.

## Components

| Component                                 | Geometry                                                                         |
| ----------------------------------------- | -------------------------------------------------------------------------------- |
| Centreline                                | the road's line                                                                  |
| Road edges                                | formation edges from each station's widths                                       |
| Formation                                 | the surface between the edges                                                    |
| Slope stakes                              | each side's catch line, from the sections' daylight points                       |
| Cut, Fill                                 | the cut/fill shading's two colours                                               |
| Clearing limit                            | each side's clearing limit                                                       |
| Ditch bottoms                             | constructed ditch bottoms from the section code points                           |
| Material, code pair and attribute shading | whether the configuration's other shading draws for these roads, and its opacity |
| Station ticks                             | chainage ticks (other roads at 0.7 of the size)                                  |
| Culverts                                  | barrels and flow arrows                                                          |

Every designed road can draw every component: an other road's geometry is built from its own last
analysis and template, the same way as the selected road's. Geometry is cached per analysis and
template (`roadDisplayGeometry`) and styled separately (`styledRoadFeatures`), so changing a look
never rebuilds geometry. Investigation roads and hidden roads draw nothing. Within each layer the
selected road draws on top, then the classes in their order (`sortKey`).

## Shading

One mode per configuration (`shading.mode`):

- **Cut or fill by interval** (`dominant`, the default): each station interval's footprint in one
  colour, by whether its cut or fill area is larger: the plan as it was.
- **Cut and fill zones** (`cut-fill`): cut and fill as they lie across each section, split where the
  ground crosses the design, so a sidehill shows cut uphill and fill downhill. `basis` compares the
  design with the original ground (default) or the prepared ground.
- **Material layers** (`material`): each surfacing course over its footprint, from the template's
  layers at each station (`surfacing` for a template without layers), each with its own look or a
  palette colour.
- **Code pairs** (`code-pair`): a fill between two section codes, each pair with its look.
- **Attribute ranges** (`attribute`): a field of the road analysis in coloured ranges: signed grade,
  grade either way, centreline cut (+) / fill (−), ground grade or curve radius. No field chosen
  reads signed grade, the field the dialog shows first (`DEFAULT_PLAN_ATTRIBUTE`). A value holds for
  half a station interval either side of its station and is never interpolated; a value the
  analysis does not have (no terrain, a tangent's radius) takes the _no value_ colour, never a
  range. An interval is `min` ≤ value < `max`, the last also taking its `max`. Drawn as a **band**
  along the centreline of a width on paper (millimetres, default 5 mm) or as **section zones** over
  the footprint between the catch points. **Generate intervals** splits a range into equal steps
  coloured from a shared ramp (RoadEng's own _Yellow to black_ among them); −6 to 9 in 10 steps is
  RoadEng's grade default.
- **None**.

Material, code-pair and attribute shading draw where the _Material, code pair and attribute shading_
component is on for the road's class and state; cut and fill take the Cut and Fill components'
looks.

## Patterns, marks and ground widths

A pattern, marks along a line and a width on the ground are carried on the styled feature as plain
properties (`lookProperties`) and turned into one sheet symbol (`lookSymbol`), which the live plan,
its legend and the plot book all draw, so the three agree. A look that sets none adds no property:
PGMaps default draws exactly as before.

- **On the plan** (`withMapLooks`): a pattern is a coloured tile (`fill-pattern`, the base fill
  stepping aside for it) or, where `mapPatternsUseSdf` says, an SDF hatch on a layer of its own
  (`-sdf-pattern`); images go through `keepSymbolImages`. Marks are a feature of their own
  (`role: 'marks'`) on one symbol layer placed along the line (`road-display-marks`), so a line drawn
  in pieces still has its marks spaced along the whole of it. A width on the ground is divided by
  cos(latitude) and drawn through `scaledLineWidth`, as reference lines are.
- **In the legend**: a patterned or marked row shows its symbol; the marks feature has no row.
- **On plot-book sheets**: patterns and marks are drawn through the sheet's own symbol functions
  (`areaSymbolOps`, `lineSymbolOps`) as an SVG fragment whose ids carry the chapter's prefix, so
  several sheets share one document. A width on the ground is drawn at the sheet's scale.

## Code lines and labels

**Code lines** draw a section code (any code the selected road's sections carry) as a line along the
selected road, broken where a section does not have it.

**Labels** have a format for the whole plan (`labels`): station, curve and culvert labels on or
off, text size in points, a pale box, a halo or no background, and a text colour. Culvert labels are
new and off by default. A class can switch its roads' labels off (`classStyles[id].labels`) and give
them a format of its own (`classStyles[id].labelFormat`, **Labels for** in the dialog): each value
it sets replaces the configuration's, and a value equal to what it would inherit is not kept, so it
follows a later change (`withLabelFormat`, `resolveLabels(configuration, classId)`). Labels are drawn
for the selected road only, in its class's format. With nothing set the labels are drawn as before,
with no inline style.

## The legend

The plan's legend reads the drawn features' own colours, dashes and names (`planLegendModel.ts`):
what a configuration changes, the legend shows. Attribute ranges are listed in their intervals'
order, _no value_ last.

## On plot-book sheets

A plan & profile chapter can draw its plan in a configuration: **Plan drawn in** in the chapter's
setup (`ReportChapter.planDisplayId`). Absent, the sheet draws its own linework exactly as before,
byte for byte. Set, `sheetDisplaySvg` draws the same styled features as the live plan for the sheet's
window of stations, in the sheet's coordinates: widths are points on paper, an attribute band its
millimetres on paper, and the sheet's legend lists what was drawn (one row; what does not fit is
shown as "…"). An id the project no longer has draws PGMaps default.

Other roads are drawn too, as the plan draws them: each road's stations inside the sheet's frame
(grown by the widest drawn part) are cut into runs (`stationRunsInFrame`), styled in the
_other roads_ state of its class, and drawn under the chapter's road in class order. A road that does
not reach the frame adds nothing. The legend names another road only where its centreline enters the
frame itself; one whose batters alone reach in is drawn but not named.

## Editing

Every edit is one project change with its own undo step, named by the dialog. A class is created,
renamed, moved up or down and deleted in **Classes**; roads are assigned one at a time, by ticking
several and moving them together, or by dragging a road onto a class. **Duplicate** copies a
configuration with its looks; deleting the drawn configuration returns the plan to PGMaps default.
PGMaps default itself cannot be edited: **New** or **Duplicate** first.

## Moving configurations between projects

**Export** writes the project's configurations as a plan display file (`planDisplayFile.ts`,
schema `pgmaps-plan-display/v1`); **Import** adds a file's configurations beside the project's own.
Roads do not travel: the file names the classes and keys each class look by its class's name, never
by id, and holds no road. Reading (`readPlanDisplayFile`):

- adds each configuration under a new id, renamed `Name (2)` where the project has the name, and
  says so;
- gives a class look to the project's class of the same name (case ignored), and adds a class with
  no roads for a name the project lacks, saying so;
- changes nothing already in the project, including which configuration the plan draws;
- checks the result with the project file's own parser (`parsePlanDisplay`): a fault anywhere, or a
  file that would take the project past a limit, refuses the whole file with its reason.

The import is one undo step. A file larger than `PLAN_DISPLAY_FILE_MAX_BYTES` is refused unread.

## Limits

| Limit                            | Value     | Constant                             |
| -------------------------------- | --------- | ------------------------------------ |
| Classes                          | 50        | `PLAN_DISPLAY_LIMITS.classes`        |
| Configurations                   | 20        | `PLAN_DISPLAY_LIMITS.configurations` |
| Code lines per configuration     | 30        | `PLAN_DISPLAY_LIMITS.codeLines`      |
| Code pairs per configuration     | 12        | `PLAN_DISPLAY_LIMITS.pairs`          |
| Material looks per configuration | 30        | `PLAN_DISPLAY_LIMITS.materials`      |
| Attribute intervals              | 24        | `PLAN_DISPLAY_LIMITS.intervals`      |
| Name length                      | 80        | `PLAN_DISPLAY_LIMITS.name`           |
| Attribute band width             | 0.5–15 mm | `PLAN_BAND_WIDTH_LIMITS`             |
| Default band width               | 5 mm      | `DEFAULT_BAND_WIDTH_MM`              |
| Label text size                  | 6–16 pt   | `PLAN_LABEL_SIZE_LIMITS`             |
| Plan display file size           | 1 MB      | `PLAN_DISPLAY_FILE_MAX_BYTES`        |

## Not built

- **RoadEng's own display configuration files.** Reading or writing V12's stored plan display
  settings needs sample files that hold them; none of the public samples (`roadeng-samples-to-decide.md`)
  does. Until one is read, a RoadEng project's display settings are neither imported nor written back.
  PGMaps' own plan display file is not RoadEng's format.
- Text along a line (RoadEng's line types that print a word): marks are PGMaps' symbols only.
- Marks and ground widths on station ticks, culverts and the shading switch, and an area's outline.
