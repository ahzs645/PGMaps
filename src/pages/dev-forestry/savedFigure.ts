// A saved view's VIA figure, apart from `FigureSheetPanel.tsx` so DOM-free files can name it without
// reaching the component (which re-exports it).
import type {
  ClassRaster,
  FigureCounts,
  FigureInput,
  Overlay,
  PartialCutNote,
} from '@/lib/forestry/viaFigure/composeFigure'
import type { CameraInfo } from '@/lib/forestry/viaFigure/cameraInfo'
import type { Point } from '@/lib/mapSheet/drawOps'
import type { NoteImage } from './blockNote'
import type { FigureIllustration } from './engineCapture'
import type { BlockCallout } from './figureCallouts'
import type { InventoryBadgeInput } from './inventoryBadge'

/** What a saved view's VIA figure is composed from, kept with its screenshot for the session. */
export type SavedFigure = {
  /** The class pass of the figure's camera, `frameImage`'s size (or the screenshot's, unframed). */
  classes: ClassRaster
  /**
   * The view framed for the sheet (`captureFramed`): the landform mid-frame through one or more
   * frames of the lens. Absent when the view could not be framed, and the screenshot is used.
   */
  frameImage?: NoteImage
  callouts: BlockCallout[]
  stationIndex: number
  /**
   * The run's perspective alteration at that station, percent, and its Table 2 class: kept only when the run's
   * figures were the assessment's when the view was saved (`captureSightline`). Read it through `capturedSightline`.
   */
  sightlinePercent: number | null
  sightlineClass: string | null
  /** Whether the save checked the run's readiness (`runFigures`). Absent on views saved before it. */
  sightlineReadiness?: 'ready' | 'withheld'
  /** Why the sightline figure was withheld when the view was saved: the run's first gap. */
  sightlineWithheld?: string
  lens: string
  /** Nearest visible block, km, and the view's horizontal field of view, degrees. */
  distanceKm: number | null
  hfovDeg: number
  facts: Array<{ label: string; value: string; items?: string[] }>
  /** The view's inventory unit (`inventoryBadge.ts`), with the record's update date the sheet does not print. */
  rating: (NonNullable<FigureInput['rating']> & { date?: string }) | null
  /** Which rule chose the inventory unit (`inventoryBadge.ts`). */
  ratingNote?: string
  /** What chose the unit, so a read made after the save fills it by the same rules (`withReadInventory`). */
  inventoryAt?: InventoryBadgeInput
  area: string
  viewpoint: string
  /** The road or viewpoint the view was saved on, as the scene names it ("Lakeshore"); the view's own name is `viewpoint`. */
  place?: string
  /** Blocks the station does not see: listed in the facts, never called out on the picture. */
  hidden?: BlockCallout[]
  /** The visual inventory had been read when the view was saved, so "no unit" is a finding rather than a gap. */
  inventoryRead?: boolean
  /** A landform split fell back: some class may be counted inside the landform that is not. */
  splitFailed: boolean
  /** Sub-landform dividers and lines of force (candidates), projected and cut to the landform. */
  lines?: Overlay[]
  /** The VQO zone pass of the same frames, when EVQO polygons were loaded. */
  zones?: ClassRaster
  /** The landform's rows in the frame (`landformCropRows`), also under a fixed frame: what report panoramas centre on. */
  landformRows?: { y: number; height: number }
  /**
   * The landform's rows (`landformCropRows`): applied at export by styles that crop to the
   * landform, so one saved view serves a strip and a full frame with the title in its sky.
   */
  crop?: { y: number; height: number }
  /** What the camera information block prints. */
  camera?: CameraInfo
  /**
   * The DEM cell the map drew the seen blocks' ground from and the run's, when the map's was at least
   * `TERRAIN_DETAIL_NOTE_RATIO` times coarser: the view line and the report's caption say so (`terrainDetailNote`).
   * Absent otherwise, and for another engine's picture.
   */
  terrainDetail?: { drawnCellMeters: number; runCellMeters: number }
  /**
   * Another engine drew the picture, and its class pass gave the outlines and the pixel figure (`engineCapture.ts`);
   * absent when PGMaps' own map did.
   */
  illustration?: FigureIllustration
  /**
   * The engine's screened pass (its trees drawn, each in its ground's class), `classes`' size; `classes` is then the
   * ground pass. Absent for PGMaps' own map.
   */
  screened?: ClassRaster
  /**
   * The scene's partial-cut blocks when the view was saved, by block id, with the Table 6 figure the run adds to X
   * (`partialCutEntries`). Their pixels are counted apart from Proposed (`FigureCounts.partialCut`). Absent: none.
   */
  partialCuts?: Array<PartialCutNote & { id: string }>
  /**
   * The other landforms the scene holds that the view sees (sub-landforms, or the whole landform beside the active
   * sub-landform), each counted on a class pass of the same frames split at it (`MAX_LANDFORM_PASSES`): the sheet's
   * further calculation columns and the report's further rows. `objective` is the landform's own (a VQO code),
   * `blocks` the block ids with ground in it. Absent: the scene holds one landform, the view was saved against
   * another landform than the open scene's, or another engine drew the picture. `outline` is its visible outline traced
   * from that pass (`traceLandform`) and `labelAt` where its name goes, image pixels of the uncropped frame: the sheet
   * outlines every landform it calculates (23 A6), and keeps the trace rather than the pass, a few hundred points
   * against a code per pixel. Absent on views saved before it: no outline is drawn.
   */
  landforms?: Array<{
    id: string
    name: string
    objective: string | null
    counts: FigureCounts
    blocks: string[]
    outline?: Point[][]
    labelAt?: Point | null
  }>
  /**
   * The block ids with ground in the figure's own landform (`blocksInLandform`), as `landforms` lists them for the
   * others: what the report cites each block on. Absent (views saved before it): every block is read on the landform.
   */
  landformBlocks?: string[]
}
