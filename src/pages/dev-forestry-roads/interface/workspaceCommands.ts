import { EXPORT_ITEMS, type RoadExport } from '@/pages/dev-forestry-roads/exportCatalog'
import {
  BadgeDollarSign,
  PaintBucket,
  Cuboid,
  DatabaseZap,
  MapPinPlus,
  FileArchive,
  History,
  FileChartLine,
  FileDiff,
  FileDigit,
  Forklift,
  Milestone,
  SquareSigma,
  ReceiptText,
  ZoomIn,
  ZoomOut,
  Sheet,
  FileChartColumn,
  MapPinCheck,
  MapPinHouse,
  Cable,
  FileCode2,
  FileCog,
  Package,
  DraftingCompass,
  FolderArchive,
  Earth,
  Globe,
  LayersPlus,
  SwatchBook,
  BookCopy,
  FileImage,
  Grid3X3,
  TableProperties,
  WavesArrowDown,
  Files,
  NotebookPen,
  SlidersHorizontal,
  ListTree,
  Container,
  Database,
  SplinePointer,
  Palette,
  BookOpen,
  Footprints,
  MountainSnow,
  ScanSearch,
  PenTool,
  RulerDimensionLine,
  ChartArea,
  ChartSpline,
  TrendingUp,
  Cylinder,
  Droplets,
  CloudRain,
  FileJson,
  LayoutPanelTop,
  MapPlus,
  Radar,
  Sigma,
  ChartNoAxesCombined,
  Copy,
  Crosshair,
  FilePlus2,
  FileSpreadsheet,
  FileStack,
  PackageOpen,
  FileText,
  FileUp,
  Focus,
  LandPlot,
  FolderTree,
  Locate,
  LocateFixed,
  MapPinned,
  MousePointer2,
  Network,
  Save,
  StickyNote,
  Shapes,
  Settings2,
  Shovel,
  Tags,
  Trees,
  Sprout,
  TreePine,
  Truck,
  WavesLadder,
  ClipboardCheck,
  Undo2,
  Waypoints,
  Plus,
  Layers2,
  Layers3,
  Triangle,
  MapPin,
  Redo2,
  HardHat,
  Calculator,
  ListOrdered,
  Waves,
  Map as PlanMap,
  Box,
  PanelLeft,
  Maximize,
  BarChart3,
  Download,
  FileInput,
  FolderOpen,
  LibraryBig,
  Library,
  Mountain,
  SunDim,
  PencilLine,
  Route,
  Satellite,
  Signpost,
  ScanLine,
  Spline,
  Table2,
  LayoutTemplate,
  Trash2,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import {
  commandTooltip,
  resolveCommandIn,
  type CommandDef,
  type CommandState,
} from '@/components/interfaces/workspaceKit'
import type { WorkflowEditor } from './workspaceLayouts'

/** A road command: an editor command names one of the road's workflow editors. */
interface RoadCommandDef extends CommandDef {
  editor?: WorkflowEditor
}

/**
 * Every command the road workspace offers, defined once. Layouts (`public/workspace-layouts.json`)
 * arrange these IDs into a ribbon, a guide or a header; every renderer reads the label, icon and
 * kind from here (through `roadKit.tsx`), and the workspace supplies one handler and one state per ID.
 * The shape of a command and the renderers are the shared interface kit's (`workspaceKit.tsx`).
 *
 * - Each command has its own icon, so two commands never look alike side by side
 *   (`workspaceCommands.test.ts`).
 * - `investigation: true` keeps the command available while the project is an access investigation
 *   (evidence only, no design yet); every other command is hidden there.
 */

/** Keep existing layout and preference IDs for the original export shortcuts. */
function exportCommandId(kind: RoadExport) {
  switch (kind) {
    case 'project':
      return 'saveProject'
    case 'geojson':
      return 'exportGis'
    case 'report-pdf':
      return 'reportPdf'
    case 'plotbook':
      return 'plotbook'
    case 'stakeout':
      return 'stakeout'
    default:
      return `export-${kind}` as const
  }
}

export const ribbonExports = EXPORT_ITEMS.map(
  (output) => ({ ...output, command: exportCommandId(output.kind) }) as const,
)

/** Index a catalog without losing the finite command IDs used by layout validation. */
export function commandRecord<T extends { command: string }, V>(entries: readonly T[], value: (entry: T) => V) {
  return Object.fromEntries(entries.map((entry) => [entry.command, value(entry)])) as Record<T['command'], V>
}

/** Layouts reference these commands by ID. The road workspace supplies their behavior. */

const additionalExportIcons: Partial<Record<RoadExport, LucideIcon>> = {
  csv: Sheet,
  report: FileChartColumn,
  'map-pdf': MapPinCheck,
  'block-sheet-pdf': MapPinHouse,
  'dline-sheet-pdf': Cable,
  landxml: FileCode2,
  'subgrade-landxml': Triangle,
  'finished-surface-landxml': Layers3,
  roadeng: FileCog,
  'roadeng-project': Package,
  dxf: DraftingCompass,
  shapefile: FolderArchive,
  geopackage: DatabaseZap,
  kmz: MapPinPlus,
  'design-model': Cuboid,
  'plotbook-pdf': BookCopy,
  'report-package': PackageOpen,
  'estimate-pdf': ReceiptText,
  'terrain-landxml': FileImage,
  'terrain-ascii': Grid3X3,
  'mass-haul-csv': FileChartLine,
  'optimal-haul-csv': Forklift,
  'optimal-areas-csv': SquareSigma,
  'optimal-inputs': FileArchive,
  'softree-location-ascii': Milestone,
  'softree-terrain-ascii': FileDigit,
  'streams-csv': WavesArrowDown,
  'culvert-schedule-csv': TableProperties,
  'provincial-evidence': Files,
  notes: NotebookPen,
  'qgis-project': LayersPlus,
  'arcgis-pro': Earth,
  'web-map-style': Globe,
  'symbol-library': SwatchBook,
}

export const workspaceCommands = {
  branding: {
    label: 'Branding',
    icon: Palette,
    description: 'Edit the interface theme or import a Brandkit brand and choose where to use it.',
    investigation: true,
  },
  ...commandRecord(ribbonExports, (entry) => ({
    label: entry.label,
    icon: additionalExportIcons[entry.kind] ?? Download,
    description: entry.description,
  })),
  cableProfile: { label: 'D-line clearance', icon: SplinePointer },
  peggingData: { label: 'Pegging data', icon: Database },
  zoomIn: { label: 'Zoom in', icon: ZoomIn },
  zoomOut: { label: 'Zoom out', icon: ZoomOut },
  mapSettings: { label: 'Map display settings', icon: SlidersHorizontal },
  planDisplay: {
    label: 'Plan display',
    icon: PaintBucket,
    description:
      'Display classes and named configurations: each road component’s look for the selected and other roads, cut/fill, material, code-pair and attribute shading, labels and code lines.',
  },
  mapLegend: { label: 'Map legend', icon: ListTree },
  haulInputs: { label: 'Material haul & cost inputs', icon: Container },

  customizeRibbon: { label: 'Customize ribbon', icon: LayoutPanelTop, kind: 'pane', investigation: true },
  newProject: { label: 'New project', icon: FilePlus2, investigation: true },
  saveProject: { label: 'Save project file', icon: Save, investigation: true },
  plotbook: { label: 'Plot book', icon: BookOpen, description: 'Opens Save and export with the plot book chosen.' },
  stakeout: {
    label: 'Stakeout CSV',
    icon: Crosshair,
    description: 'Opens Save and export with the stakeout CSV chosen.',
  },
  reportPdf: { label: 'Report PDF', icon: FileText, description: 'Opens Save and export with the PDF report chosen.' },
  exportGis: {
    label: 'Road GeoJSON',
    icon: FileJson,
    description: 'Opens Save and export with the road GeoJSON chosen.',
  },
  fieldNotes: { label: 'Field notes', icon: StickyNote, investigation: true },
  importReference: {
    label: 'Layers',
    icon: FolderTree,
    description: 'Add GIS files or a folder, show or hide layers, and fit them on the plan.',
  },
  drawProfile: { label: 'Draw terrain profile', icon: ChartArea },
  groundDrainage: {
    label: 'Existing-ground drainage',
    icon: CloudRain,
    description:
      'Route flow over the terrain inside an area you draw, import or take from a block, with no road needed. Its streams and catchments stay on the plan while you peg.',
  },
  drawBlock: { label: 'Draw cutblock', icon: Trees },
  drawStream: { label: 'Draw stream', icon: Waves },
  drawAvoid: { label: 'Draw avoidance area', icon: Shapes, description: 'Draw an area route searches keep out of.' },
  importAlignment: { label: 'Import road line', icon: FileUp },
  duplicateRoad: { label: 'Duplicate road', icon: Copy, altLabels: ['Copy as design'] },
  deleteRoad: { label: 'Delete road', icon: Trash2 },
  traceRoad: { label: 'Trace existing road', icon: Footprints },
  inspect: { label: 'Inspect map', icon: MousePointer2 },
  crossSection: { label: 'Cross-section', icon: ScanLine },
  sectionCsv: { label: 'Export section CSV', icon: FileSpreadsheet },
  templates: {
    label: 'Template library',
    icon: FileStack,
    description: 'Named section templates and the stations they apply to, in Engineering settings.',
  },
  materials: { label: 'Ground materials', icon: Shovel },
  massHaul: { label: 'Mass haul', icon: ChartNoAxesCombined },
  gradeDiagram: {
    label: 'Grade along road',
    icon: TrendingUp,
    description: 'The road and ground grade along the road, against the grade limits.',
  },
  costBreakdown: {
    label: 'Cost breakdown',
    icon: BadgeDollarSign,
    description:
      'The road’s covered estimate item by item, with each rate and where along the road the cost falls. Rates are edited here.',
  },
  fullCosts: {
    label: 'Compare route costs',
    icon: Calculator,
    description: 'The complete cost of each route: build, haul and the work this road leaves for others.',
  },
  network: {
    label: 'Network planning',
    icon: Network,
    description: 'Plan the roads that reach the blocks as one network.',
  },
  sweptPath: { label: 'Vehicle swept path', icon: Truck },
  cable: { label: 'Draw D-line', icon: Spline, description: 'Draw a cable yarding line and check its deflection.' },
  landing: { label: 'Landing deflection', icon: LandPlot },
  fitRoad: { label: 'Fit selected road', icon: Locate },
  fitAll: { label: 'Fit all roads', icon: MapPinned, investigation: true },
  fitTerrain: { label: 'Fit terrain', icon: Focus, investigation: true },
  contours: {
    label: 'Contours',
    icon: WavesLadder,
    description: "The loaded terrain's contours, and lighter regional contours beyond it. Drawn only.",
    investigation: true,
  },
  stationLabels: { label: 'Station labels', icon: Tags, description: 'Station labels along the selected road.' },
  waybackTimeline: {
    label: 'Historical imagery timeline',
    icon: History,
    description:
      'Step through the Esri Wayback releases that changed the imagery at the map centre, with their capture dates.',
    investigation: true,
  },
  sentinel2: {
    label: 'Sentinel-2 imagery',
    icon: Satellite,
    description: 'Sentinel-2 scenes under the plan, chosen by date and read from the network. Evidence only.',
    investigation: true,
  },
  canopyHeight: {
    label: 'Canopy height',
    icon: TreePine,
    description:
      "Canopy height over the plan from Meta CHM v2, ETH 2020 or your own canopy height model, and what the active road's corridor reads off Meta CHM v2.",
    investigation: true,
  },
  forestData: {
    label: 'Forest data',
    icon: Sprout,
    description:
      'Biomass, forest loss and land cover over the plan, or a raster of your own, from the shared source catalogue. Evidence only.',
    investigation: true,
  },
  terrainData: {
    label: 'Terrain rasters',
    icon: SunDim,
    description:
      'A bare earth, hillshade or slope GeoTIFF of your own over the plan, drawn as shaded relief, a hillshade or slope classes. Display only: the project terrain is not changed.',
    investigation: true,
  },
  layerGallery: {
    label: 'Layer gallery',
    icon: Library,
    description:
      'Add reference layers to the plan: BEC zones, tenures, parks, wildlife ranges, streams, CCISS suitability and more, read live from their publishers. Reference only, never a constraint or a search input.',
    investigation: true,
  },
  earthworks: {
    label: 'Earthworks',
    icon: Layers2,
    description: "The road's corridor, clearing, formation, edges and ditches on the plan.",
  },
  lidar: {
    label: 'BC LiDAR sample',
    icon: Radar,
    description:
      'Opens the classified-ground 1 m LiDAR DTM near Prince George as a new project, in place of the open one.',
  },
  regional: {
    label: 'Regional DEM',
    icon: MountainSnow,
    description:
      'Puts coarse regional terrain under this project, for reconnaissance only. Undo returns the terrain it had.',
  },
  detailedDem: {
    label: 'Load 1 m DEM',
    icon: ScanSearch,
    investigation: true,
    description:
      'Load a bounded area of bare-earth terrain (NRCan, LidarBC, BC CDED or Google GEM-15) around imported blocks, roads or the map view.',
  },
  peg: { label: 'Peg road', icon: Plus },
  extend: { label: 'Extend road', icon: Waypoints },
  editPoints: { label: 'Edit points', icon: MapPin },
  culverts: { label: 'Culverts', icon: Cylinder },
  startDesign: { label: 'Start design', icon: PenTool, investigation: true },
  loadMapped: {
    label: 'Load mapped roads in view',
    icon: MapPlus,
    description: "Load every mapped road in the plan's view as its own road, each in its own colour.",
    investigation: true,
  },
  undo: { label: 'Undo', icon: Undo2, altLabels: ['Undo point'], investigation: true },
  redo: { label: 'Redo', icon: Redo2, investigation: true },
  engineering: { label: 'Engineering inputs', icon: HardHat, kind: 'editor', editor: 'engineering' },
  quantities: { label: 'Quantities', icon: Sigma },
  stations: { label: 'Station table', icon: ListOrdered },
  drainage: { label: 'Drainage', icon: Droplets },
  plan: { label: 'Plan view', icon: PlanMap, investigation: true },
  terrain3d: { label: '3D terrain', icon: Box },
  controls: { label: 'Road controls', icon: PanelLeft, investigation: true },
  fullscreen: { label: 'Full screen', icon: Maximize, altLabels: ['Exit full screen'], investigation: true },
  summarySettings: { label: 'Road summary settings', icon: Settings2, kind: 'pane' },
  summary: { label: 'Road summary', icon: BarChart3 },
  projects: { label: 'Project library', icon: LibraryBig, investigation: true },
  open: {
    label: 'Open project file',
    icon: FolderOpen,
    investigation: true,
    description: 'A saved road project, or a RoadEng design, terrain or zipped project as a new project.',
  },
  export: { label: 'Save and export', icon: Download, investigation: true },
  terrain: { label: 'Terrain settings', icon: Mountain, kind: 'editor', editor: 'terrain' },
  import: {
    label: 'Import terrain',
    icon: FileInput,
    description: 'A GeoTIFF, LAS or LAZ, or a RoadEng terrain (.terx) with what was drawn on it.',
  },
  placeOnMap: {
    label: 'Place on map',
    icon: LocateFixed,
    description:
      'Put a project on a flat plane on the map: in its coordinate system, or by matching design points to map positions. Roads, layers and terrain move together.',
  },
  sketch: { label: 'Sketch a road', icon: PencilLine },
  alignment: { label: 'Alignment tools', icon: Route, kind: 'editor', editor: 'design' },
  findRoute: {
    label: 'Find best route',
    altLabels: ['Plan block access'],
    icon: Signpost,
    description:
      'Compare access to a block or point before the first road, or compare routes between an existing design’s ends.',
  },
  section: { label: 'Road template', icon: RulerDimensionLine, kind: 'editor', editor: 'template' },
  review: { label: 'Design checks', icon: ClipboardCheck, kind: 'editor', editor: 'review' },
  compare: { label: 'Compare roads', icon: Table2 },
  compareRoadEng: {
    label: 'Compare with RoadEng…',
    icon: FileDiff,
    description:
      "Set the costs a RoadEng design stores, or a RoadEng Mass Haul or Optimal Haul export or Softree Optimal Areas file, beside the active road's own results. Nothing is written to the project.",
  },
  profile: { label: 'Road profile', icon: ChartSpline },
  chooseInterface: { label: 'Switch interface', icon: LayoutTemplate, kind: 'pane', investigation: true },
} satisfies Record<string, RoadCommandDef>
export type WorkspaceCommand = keyof typeof workspaceCommands
/** Commands that show a workflow editor; the workspace derives their handlers from `editor`. */
export type EditorCommand = {
  [K in WorkspaceCommand]: (typeof workspaceCommands)[K] extends { kind: 'editor' } ? K : never
}[WorkspaceCommand]
export const workspaceCommandIds = Object.keys(workspaceCommands) as WorkspaceCommand[]

export type { CommandState }
export { commandTooltip }

export const commandDef = (id: WorkspaceCommand): RoadCommandDef => workspaceCommands[id]
export const isWorkspaceCommand = (id: string): id is WorkspaceCommand =>
  Object.prototype.hasOwnProperty.call(workspaceCommands, id)

/** The label, icon and availability a renderer shows for one command, from the definition and its state. */
export const resolveCommand = (id: WorkspaceCommand, state: CommandState | undefined, disabled = false) =>
  resolveCommandIn(workspaceCommands, id, state, disabled)

/** Commands that must stay out of an access investigation, which has evidence but no design yet. */
export const designOnlyCommands = workspaceCommandIds.filter((id) => !commandDef(id).investigation)
