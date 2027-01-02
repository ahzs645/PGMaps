import { useMemo, useState } from 'react'
import type { Cloud } from '../cloud'
import type { SceneExtra } from '../extras/sceneExtra'
import { moved, outside, placeFile, type PlacementChoice } from '../structure/placement'
import { useLayerFile, type FileKind } from '../structure/useLayerFile'
import { num } from '../viewState'
import type { Acquisition } from './acquisition'
import type { OcclusionOptions, ScannerOptions } from './scene'

type Code = typeof import('./parts')
const KIND: FileKind<Acquisition, Code> = {
  maxBytes: (code) => code.MAX_FILE_BYTES,
  tooBig: 'Choose a JSON file up to 32 MiB.',
  badJson: 'The selected file contains invalid JSON.',
  unreadable: 'Could not read the selected file.',
  code: () => import('./parts'),
  parse: (code, raw) => code.parseAcquisition(raw),
  example: (code) => code.acquisitionExample(),
}
export type AcquisitionLayer = 'scanner' | 'occlusion'
interface AcquisitionState {
  scanner: ScannerOptions
  occlusion: OcclusionOptions
  choice: PlacementChoice
}

/** One collection file describes both layers: the scanner's path and stations, and the voxels it could not see. */
export function useAcquisition(cloud: Cloud, start: { hash: string; scanner: boolean; occlusion: boolean }) {
  const [wanted, setWanted] = useState({ scanner: start.scanner, occlusion: start.occlusion })
  const [state, setState] = useState<AcquisitionState | null>(null)
  const [item, setItem] = useState<number | null>(null)
  const [cell, setCell] = useState<number | null>(null)
  const [playing, setPlaying] = useState(false)
  const clearItem = () => {
    setItem(null)
    setPlaying(false)
  }
  const source = useLayerFile(KIND, ({ data, code }, from) => {
    setState({ scanner: code.SCANNER, occlusion: code.firstOcclusion(data), choice: {} })
    clearItem()
    setCell(null)
    setWanted((old) => {
      const next = {
        scanner: old.scanner || from === 'scanner',
        occlusion: old.occlusion || from === 'occlusion',
      }
      const positions = data.paths.length > 0 || data.stations.length > 0
      // A file without the product that was asked for shows the one it has.
      return (next.scanner && positions) || (next.occlusion && data.occlusion)
        ? next
        : { scanner: true, occlusion: true }
    })
  })
  const { file } = source
  const data = file?.data
  const code = file?.code
  const grid = data?.occlusion
  const ready = {
    scanner: !!data && (data.paths.length > 0 || data.stations.length > 0),
    occlusion: !!grid,
  }
  const visible = { scanner: wanted.scanner && ready.scanner, occlusion: wanted.occlusion && ready.occlusion }
  const synthetic = data?.source === 'synthetic'

  const box = useMemo(() => (file ? file.code.acquisitionBox(file.data) : null), [file])
  const choice = state?.choice
  const placement = useMemo(
    () => (box ? placeFile(cloud, box, synthetic, choice) : null),
    [cloud, box, synthetic, choice],
  )
  const shift = placement?.shift
  const bounds = useMemo(() => (box && shift ? outside(cloud, moved(box, shift)) : null), [cloud, box, shift])
  const adrift = placement?.spot === 'centre'

  const scannerOptions = state?.scanner
  const items = useMemo(
    () => (file && scannerOptions ? file.code.scannerItems(file.data, scannerOptions) : null),
    [file, scannerOptions],
  )
  const path = useMemo(
    () =>
      visible.scanner && code && items && shift && items.count
        ? code.scannerGeometry(items, shift, cloud.detailTile ? 20 : cloud.size)
        : null,
    [visible.scanner, code, items, shift, cloud],
  )
  const marked = useMemo(
    () =>
      path && code && items && shift && item !== null
        ? code.withMark(path, code.scannerPosition(items, item), shift, 0.3)
        : path,
    [path, code, items, shift, item],
  )

  const occlusionOptions = state?.occlusion
  const filters = occlusionOptions && { hidden: occlusionOptions.hidden, range: occlusionOptions.range }
  const voxels = useMemo(
    () => (code && grid && occlusionOptions ? code.occlusionItems(grid, occlusionOptions) : null),
    // The colour does not change which voxels are shown, and their pick numbers must outlive it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [code, grid, filters?.hidden, filters?.range],
  )
  const colour = occlusionOptions?.colour
  const cubes = useMemo(
    () =>
      visible.occlusion && code && grid && voxels?.cells.length && colour && shift
        ? code.occlusionGeometry(grid, voxels.cells, colour, shift)
        : null,
    [visible.occlusion, code, grid, voxels, colour, shift],
  )
  const markedCubes = useMemo(
    () =>
      cubes && code && grid && voxels && shift && cell !== null
        ? code.withMark(
            cubes.geometry,
            code.cellCenter(grid, voxels.cells[cell].index),
            shift,
            Math.max(0.1, grid.size * 0.53),
          )
        : (cubes?.geometry ?? null),
    [cubes, code, grid, voxels, shift, cell],
  )

  function setScanner(changes: Partial<ScannerOptions>) {
    // Anything but a new palette renumbers the samples and stations.
    if (Object.keys(changes).some((key) => key !== 'palette')) clearItem()
    setState((old) => old && { ...old, scanner: { ...old.scanner, ...changes } })
  }
  function setOcclusion(changes: Partial<OcclusionOptions>) {
    if (changes.hidden || changes.range !== undefined) setCell(null)
    setState((old) => old && { ...old, occlusion: { ...old.occlusion, ...changes } })
  }
  /** `playing` stays as it is while playback itself moves the pick. */
  function step(next: number) {
    const active = items?.trackAt(next)?.index
    if (active !== undefined)
      setState(
        (old) => old && { ...old, scanner: old.scanner.active === active ? old.scanner : { ...old.scanner, active } },
      )
    setItem(next)
  }
  const pickItem = (next: number | null) => {
    setPlaying(false)
    if (next === null) setItem(null)
    else step(next)
  }
  const Card = code?.AcquisitionCard
  // The status bar stays in view when a card replaces the legend.
  const unplaced = adrift && !synthetic ? ' (not at real position)' : ''
  const ScannerLegend = code?.ScannerLegend
  const OcclusionLegend = code?.OcclusionLegend

  const scanner = {
    key: 'scanner',
    visible: visible.scanner,
    show(on) {
      if (!on) clearItem()
      setWanted((old) => ({ ...old, scanner: on }))
    },
    geometry: marked,
    bounds,
    summary:
      path && items ? num(items.count) + (synthetic ? ' synthetic' : '') + ' scanner positions' + unplaced : undefined,
    pick: pickItem,
    clear: clearItem,
    inspection: path && Card && items && item !== null && (
      <Card shown={{ kind: 'scanner', items, item }} synthetic={synthetic} pick={pickItem} />
    ),
    legend: path && ScannerLegend && items && <ScannerLegend items={items} synthetic={synthetic} adrift={adrift} />,
  } satisfies SceneExtra
  const occlusion = {
    key: 'occlusion',
    visible: visible.occlusion,
    show(on) {
      if (!on) setCell(null)
      setWanted((old) => ({ ...old, occlusion: on }))
    },
    geometry: markedCubes,
    bounds,
    summary:
      cubes && voxels
        ? num(voxels.cells.length) + (synthetic ? ' synthetic' : '') + ' occlusion voxels' + unplaced
        : undefined,
    pick: setCell,
    clear: () => setCell(null),
    inspection: cubes && Card && grid && voxels && cell !== null && (
      <Card shown={{ kind: 'occlusion', grid, cells: voxels.cells, item: cell }} synthetic={synthetic} pick={setCell} />
    ),
    legend: cubes && OcclusionLegend && voxels && occlusionOptions && (
      <OcclusionLegend options={occlusionOptions} totals={voxels.totals} synthetic={synthetic} adrift={adrift} />
    ),
  } satisfies SceneExtra
  return {
    scanner: scanner as SceneExtra,
    occlusion: occlusion as SceneExtra,
    source,
    ready,
    /** A link named the layer, and there is nothing to draw until a person picks a file or the example. */
    asked: { scanner: wanted.scanner && !file, occlusion: wanted.occlusion && !file },
    synthetic,
    placement,
    setChoice: (next: PlacementChoice) => setState((old) => old && { ...old, choice: next }),
    /** The file's whole extent in the scene. */
    box: box && shift ? moved(box, shift) : null,
    items,
    item,
    pickItem,
    step,
    playing,
    setPlaying,
    scannerOptions,
    setScanner,
    voxels,
    cell,
    pickCell: setCell,
    /** False when there are too many open faces for cubes and the voxels are drawn as dots. */
    solid: cubes?.solid ?? true,
    faces: cubes?.faces ?? null,
    occlusionOptions,
    setOcclusion,
    close() {
      source.close()
      setWanted({ scanner: false, occlusion: false })
      setState(null)
      clearItem()
      setCell(null)
    },
  }
}
export type AcquisitionFile = Omit<ReturnType<typeof useAcquisition>, AcquisitionLayer>
