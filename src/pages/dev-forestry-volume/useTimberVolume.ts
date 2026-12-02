/**
 * The timber volume page's state: the areas (imported, drawn or the view), the sources brought
 * (volume GeoTIFFs, polygon layers with an m³/ha field), the inventory rules, and for the area in
 * hand the reads (VRI live from DataBC, ESA CCI biomass from CEDA, the brought rasters) and every
 * estimate made from them, compared and ranked. Reads follow the area: a new area aborts the last.
 * Kept for the session only.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { rasterDeps } from '@/components/raster-data/rasterDeps'
import { blockNames } from '@/lib/featureNames'
import { readGeoFiles } from '@/lib/geoFileImport'
import { joinShapes, type Shape } from '@/lib/geo/albersOverlay'
import { commonFootprint, type CommonFootprint } from '@/lib/forestry/timberVolume/compare'
import { VOLUME_DENSITY_STYLE } from '@/lib/forestry/timberVolume/densityClasses'
import { bestAvailable, methodStates } from '@/lib/forestry/timberVolume/methods'
import { polygonEstimate, volumeFieldCandidates } from '@/lib/forestry/timberVolume/polygonArea'
import { BIOMASS_SCENARIO_DEFAULTS, biomassToVolumeScale, rasterEstimate } from '@/lib/forestry/timberVolume/rasterArea'
import type { VolumeEstimate, VolumeEvidence, VolumeQuantity } from '@/lib/forestry/timberVolume/types'
import { clipVriToArea, readVriForArea, vriEstimate, type VriPieceResult } from '@/lib/forestry/timberVolume/vriArea'
import type { RawFeature } from '@/lib/forestry/wfsReads'
import { VRI_BASELINE_RULES, type VriVolumeRules } from '@/lib/forestry/vriVolume'
import { rasterSource } from '@/lib/rasterSources/catalogue'
import { readSourceWindows } from '@/lib/rasterSources/read'
import type { RasterSource } from '@/lib/rasterSources/types'
import { shapeBounds, type RasterWindow } from '@/lib/rasterSources/window'

export interface VolumeArea {
  id: string
  name: string
  shape: Shape
}

/** What a brought volume file is: it sets the method, the evidence and the quantity's default. */
export type ImportKind = 'local' | 'ntems' | 'globbiomass' | 'other'

export const IMPORT_KINDS: Record<
  ImportKind,
  { label: string; methodId: string; evidence: VolumeEvidence; quantity: VolumeQuantity; definition: string }
> = {
  local: {
    label: 'LiDAR, enhanced inventory or licensee volume (local)',
    methodId: 'bc_evri_lefi_volume_import',
    evidence: 'imported',
    quantity: 'unknown',
    definition: 'As its provider defines it: name the utilization and deductions before comparing',
  },
  ntems: {
    label: 'NRCan NTEMS gross stem volume 2022',
    methodId: 'nrcan_ntems_gsv_2022',
    evidence: 'national',
    quantity: 'gross-stem',
    definition: 'Gross stem volume, NTEMS 2022, 30 m; strategic monitoring, not operational',
  },
  globbiomass: {
    label: 'GlobBiomass 2010 growing-stock volume',
    methodId: 'globbiomass_2010_gsv',
    evidence: 'national',
    quantity: 'gross-stem',
    definition: 'Growing-stock volume, GlobBiomass 2010; its own tree-size and bark conventions',
  },
  other: {
    label: 'Another volume raster or layer',
    methodId: 'bc_evri_lefi_volume_import',
    evidence: 'imported',
    quantity: 'unknown',
    definition: 'Definition not given',
  },
}

export interface RasterImport {
  id: string
  name: string
  files: File[]
  kind: ImportKind
  quantity: VolumeQuantity
}
export interface LayerImport {
  id: string
  name: string
  features: GeoJSON.Feature[]
  field: string
  fields: string[]
  kind: ImportKind
  quantity: VolumeQuantity
}

export interface BiomassScenario {
  enabled: boolean
  stemFraction: number
  woodDensityMgM3: number
  year: number
}

/** Cells read for one area from a brought raster or the biomass map. */
export const AREA_MAX_CELLS = 32_000_000

const guessKind = (name: string): ImportKind =>
  /ntems|gross[_ -]?stem|\bgsv\b|CA_.*volume/i.test(name)
    ? 'ntems'
    : /globbiomass|gsv_2010/i.test(name)
      ? 'globbiomass'
      : 'local'

let made = 0
const nextId = (prefix: string) => `${prefix}-${++made}`

/** The polygons of a collection, as shapes. */
const polygonsOf = (collection: GeoJSON.FeatureCollection) =>
  collection.features.filter(
    (f): f is GeoJSON.Feature<Shape> => f.geometry?.type === 'Polygon' || f.geometry?.type === 'MultiPolygon',
  )

/** A raster source over picked files, in the page's density classes. */
const fileSource = (name: string): RasterSource => ({
  id: `volume-file:${name}`,
  label: name,
  theme: 'other',
  detail: 'A volume raster you brought',
  page: 'https://pgmaps.ahmadjalil.com/',
  credit: name,
  licence: 'As its owner licenses it',
  access: { kind: 'files' },
  values: { unit: 'm³/ha', type: 'float32' },
  style: VOLUME_DENSITY_STYLE,
})

type Read<T> = { key: string; value: T | null; error: string | null; loading: boolean }
const idle = <T>(): Read<T> => ({ key: '', value: null, error: null, loading: false })
const message = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback)
const aborted = (e: unknown) => (e as { name?: string })?.name === 'AbortError'

export function useTimberVolume() {
  const [areas, setAreas] = useState<VolumeArea[]>([])
  const [selected, setSelected] = useState<string | null>(null)
  const [rules, setRules] = useState<VriVolumeRules>(VRI_BASELINE_RULES)
  const [rasters, setRasters] = useState<RasterImport[]>([])
  const [layers, setLayers] = useState<LayerImport[]>([])
  const [biomass, setBiomass] = useState<BiomassScenario>({ enabled: true, ...BIOMASS_SCENARIO_DEFAULTS, year: 2024 })
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null)

  // The area in hand: one area, or every area as one.
  const area = useMemo((): VolumeArea | null => {
    if (selected === 'all' && areas.length > 1) {
      try {
        return { id: 'all', name: `All ${areas.length} areas`, shape: joinShapes(areas.map((a) => a.shape)) }
      } catch {
        return null
      }
    }
    return areas.find((a) => a.id === selected) ?? areas[0] ?? null
  }, [areas, selected])
  const areaKey = area ? `${area.id}|${areas.length}` : ''

  // --- Reads ---------------------------------------------------------------------------------------
  const [vri, setVri] = useState<Read<{ features: RawFeature[]; truncated: boolean }>>(idle)
  const [vriCount, setVriCount] = useState(0)
  const [vriRevision, setVriRevision] = useState(0)
  useEffect(() => {
    if (!area) return setVri(idle())
    const controller = new AbortController()
    const key = `${areaKey}|${vriRevision}`
    setVri({ key, value: null, error: null, loading: true })
    setVriCount(0)
    readVriForArea(area.shape, (url, init) => fetch(url, init), { signal: controller.signal, onPage: setVriCount })
      .then((value) => setVri({ key, value, error: null, loading: false }))
      .catch((e) => {
        if (!aborted(e))
          setVri({
            key,
            value: null,
            error: message(e, 'The inventory could not be read from DataBC.'),
            loading: false,
          })
      })
    return () => controller.abort()
    // The area's key names it; the area object follows it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [areaKey, vriRevision])

  const cci = useMemo(() => rasterSource('esa-cci-biomass'), [])
  const [biomassRead, setBiomassRead] = useState<Read<RasterWindow[]>>(idle)
  useEffect(() => {
    if (!area || !biomass.enabled || !cci) return setBiomassRead(idle())
    const controller = new AbortController()
    const key = `${areaKey}|${biomass.year}`
    setBiomassRead({ key, value: null, error: null, loading: true })
    readSourceWindows(
      cci,
      shapeBounds(area.shape),
      { maxCells: AREA_MAX_CELLS, year: biomass.year },
      rasterDeps(controller.signal),
    )
      .then((value) => setBiomassRead({ key, value, error: null, loading: false }))
      .catch((e) => {
        if (!aborted(e))
          setBiomassRead({ key, value: null, error: message(e, 'ESA CCI biomass could not be read.'), loading: false })
      })
    return () => controller.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [areaKey, biomass.enabled, biomass.year, cci])

  const rasterKey = rasters.map((r) => r.id).join(',')
  const [rasterReads, setRasterReads] = useState<Record<string, Read<RasterWindow[]>>>({})
  useEffect(() => {
    if (!area || !rasters.length) return setRasterReads({})
    const controller = new AbortController()
    setRasterReads(
      Object.fromEntries(rasters.map((r) => [r.id, { key: areaKey, value: null, error: null, loading: true }])),
    )
    for (const r of rasters)
      readSourceWindows(
        fileSource(r.name),
        shapeBounds(area.shape),
        { maxCells: AREA_MAX_CELLS, files: r.files },
        rasterDeps(controller.signal),
      )
        .then((value) =>
          setRasterReads((p) => ({ ...p, [r.id]: { key: areaKey, value, error: null, loading: false } })),
        )
        .catch((e) => {
          if (!aborted(e))
            setRasterReads((p) => ({
              ...p,
              [r.id]: { key: areaKey, value: null, error: message(e, `${r.name} could not be read.`), loading: false },
            }))
        })
    return () => controller.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [areaKey, rasterKey])

  // --- Estimates -----------------------------------------------------------------------------------
  const clipped = useMemo(
    () => (area && vri.value ? clipVriToArea(area.shape, vri.value.features) : null),
    [area, vri.value],
  )
  const vriResult = useMemo(
    () => (clipped ? vriEstimate(clipped.pieces, clipped.areaHa, rules, { truncated: vri.value?.truncated }) : null),
    [clipped, rules, vri.value],
  )
  const results = useMemo(() => {
    if (!area)
      return {
        estimates: [] as VolumeEstimate[],
        comparisons: [] as { estimate: VolumeEstimate; common: CommonFootprint }[],
      }
    const estimates: VolumeEstimate[] = []
    const rasterSide: { estimate: VolumeEstimate; windows: RasterWindow[]; scale: number }[] = []
    if (vriResult) estimates.push(vriResult.estimate)
    for (const r of rasters) {
      const windows = rasterReads[r.id]?.value
      if (!windows) continue
      const kind = IMPORT_KINDS[r.kind]
      const estimate = rasterEstimate(windows, area.shape, {
        methodId: kind.methodId,
        label: r.name,
        quantity: r.quantity,
        definition: kind.definition,
        evidence: kind.evidence,
        source: `${r.name} (${r.files.length} file${r.files.length === 1 ? '' : 's'})`,
      })
      estimates.push(estimate)
      rasterSide.push({ estimate, windows, scale: 1 })
    }
    for (const l of layers) {
      const kind = IMPORT_KINDS[l.kind]
      const { estimate } = polygonEstimate(area.shape, l.features, l.field, {
        label: `${l.name} · ${l.field}`,
        quantity: l.quantity,
        definition: kind.definition,
        source: l.name,
      })
      estimates.push({ ...estimate, methodId: kind.methodId, evidence: kind.evidence })
    }
    if (biomass.enabled && biomassRead.value && cci) {
      const scale = biomassToVolumeScale(biomass.stemFraction, biomass.woodDensityMgM3)
      const estimate = rasterEstimate(biomassRead.value, area.shape, {
        methodId: 'esa_cci_biomass_volume_scenario',
        label: `ESA CCI biomass ${biomass.year} as stem volume`,
        quantity: 'biomass-scenario',
        definition: `Above-ground biomass × ${biomass.stemFraction} stem fraction ÷ ${biomass.woodDensityMgM3} Mg/m³ wood density: a scenario, not merchantable volume`,
        evidence: 'scenario',
        source: cci.credit,
        dates: [String(biomass.year)],
        scale,
      })
      estimates.push(estimate)
      rasterSide.push({ estimate, windows: biomassRead.value, scale })
    }
    const comparisons = vriResult
      ? rasterSide.map(({ estimate, windows, scale }) => ({
          estimate,
          common: commonFootprint(
            vriResult.pieces.map((p) => ({ geometry: p.geometry, density: p.result.density })),
            windows,
            area.shape,
            { scale },
          ),
        }))
      : []
    return { estimates, comparisons }
  }, [area, vriResult, rasters, rasterReads, layers, biomass, biomassRead.value, cci])

  const best = useMemo(() => bestAvailable(results.estimates), [results.estimates])
  const states = useMemo(
    () => methodStates(results.estimates, { vriFailed: !!vri.error }),
    [results.estimates, vri.error],
  )

  // --- Areas and imports -----------------------------------------------------------------------------
  const addArea = useCallback((shape: Shape, name?: string) => {
    const id = nextId('area')
    setAreas((list) => {
      const next = [...list, { id, name: name ?? `Drawn area ${list.length + 1}`, shape }]
      return next
    })
    setSelected(id)
  }, [])
  const removeArea = useCallback((id: string) => {
    setAreas((list) => list.filter((a) => a.id !== id))
    setSelected((s) => (s === id ? null : s))
  }, [])
  const clearAreas = useCallback(() => {
    setAreas([])
    setSelected(null)
  }, [])

  /**
   * Files picked or dropped together: polygons become areas (a block each, named as every page names
   * blocks); a layer with a volume-like field also becomes a source; GeoTIFFs become volume rasters.
   */
  const importFiles = useCallback(async (files: File[]) => {
    const read = await readGeoFiles(files)
    const added: string[] = []
    const newAreas: VolumeArea[] = []
    for (const c of read.collections) {
      const polygons = polygonsOf(c.collection)
      if (!polygons.length) continue
      const names = blockNames(
        polygons.map((f) => f.properties ?? {}),
        c.name,
      )
      polygons.forEach((f, i) =>
        newAreas.push({ id: nextId('area'), name: names[i] ?? `${c.name} ${i + 1}`, shape: f.geometry }),
      )
      added.push(`${polygons.length} area${polygons.length === 1 ? '' : 's'} from ${c.name}`)
      const fields = volumeFieldCandidates(polygons)
      if (fields.length && /vol|m3|gsv|cubic/i.test(fields[0])) {
        setLayers((list) => [
          ...list,
          {
            id: nextId('layer'),
            name: c.name,
            features: polygons,
            field: fields[0],
            fields,
            kind: guessKind(c.name),
            quantity: IMPORT_KINDS[guessKind(c.name)].quantity,
          },
        ])
        added.push(`${c.name} as a volume layer (${fields[0]})`)
      }
    }
    const tiffs = read.unread.filter((f) => /\.tiff?$/i.test(f.name))
    if (tiffs.length) {
      setRasters((list) => [
        ...list,
        ...tiffs.map((f) => ({
          id: nextId('raster'),
          name: f.name,
          files: [f],
          kind: guessKind(f.name),
          quantity: IMPORT_KINDS[guessKind(f.name)].quantity,
        })),
      ])
      added.push(`${tiffs.length} volume GeoTIFF${tiffs.length === 1 ? '' : 's'}`)
    }
    if (newAreas.length) {
      setAreas((list) => [...list, ...newAreas])
      setSelected(newAreas.length > 1 ? 'all' : newAreas[0].id)
    }
    const failed = [
      ...read.failures,
      ...read.unread.filter((f) => !/\.tiff?$/i.test(f.name)).map((f) => `${f.name}: not a GIS file this page reads.`),
    ]
    setNotice(
      added.length
        ? { text: `Added ${added.join('; ')}.${failed.length ? ` ${failed.join(' ')}` : ''}` }
        : { text: failed.join(' ') || 'Nothing in those files could be used.', error: true },
    )
  }, [])

  return {
    areas,
    area,
    selected: area?.id ?? null,
    setSelected,
    addArea,
    removeArea,
    clearAreas,
    importFiles,
    rules,
    setRules,
    rasters,
    setRasters,
    layers,
    setLayers,
    biomass,
    setBiomass,
    notice,
    setNotice,
    vri: { ...vri, count: vriCount, retry: () => setVriRevision((n) => n + 1) },
    vriPieces: (vriResult?.pieces ?? []) as VriPieceResult[],
    biomassRead,
    rasterReads,
    fileSource,
    ...results,
    best,
    states,
  }
}

export type TimberVolumeState = ReturnType<typeof useTimberVolume>
