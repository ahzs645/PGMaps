/**
 * The timber volume page's state: the areas (imported, drawn or the view), the sources brought
 * (volume GeoTIFFs, polygon layers with an m³/ha field), the inventory rules, and for the area in
 * hand the reads (VRI live from DataBC, ESA CCI biomass from CEDA, the brought rasters) and every
 * estimate made from them, compared and ranked. Reads follow the area: a new area aborts the last.
 * Kept for the session only.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useAreaVolume } from '@/components/forestry-volume/useAreaVolume'
import { rasterDeps } from '@/components/raster-data/rasterDeps'
import { blockNames } from '@/lib/featureNames'
import { readGeoFiles } from '@/lib/geoFileImport'
import { area as albersArea, joinShapes, SQ_M_PER_HA, toAlbers, type Shape } from '@/lib/geo/albersOverlay'
import { commonFootprint, type CommonFootprint } from '@/lib/forestry/timberVolume/compare'
import { VOLUME_DENSITY_STYLE } from '@/lib/forestry/timberVolume/densityClasses'
import { bestAvailable, methodStates, setAsideReason } from '@/lib/forestry/timberVolume/methods'
import { polygonEstimate, volumeFieldCandidates } from '@/lib/forestry/timberVolume/polygonArea'
import {
  BIOMASS_SCENARIO_DEFAULTS,
  biomassToVolumeScale,
  rasterEstimate,
  rasterValueAt,
} from '@/lib/forestry/timberVolume/rasterArea'
import { readFieldFile, type FieldFile } from '@/lib/forestry/timberVolume/fieldFile'
import {
  compileTrees,
  fillHeights,
  mapCorrectedEstimate,
  plotMeanEstimate,
  plotsInside,
  vriValueAt,
  type CompileOptions,
} from '@/lib/forestry/timberVolume/fieldSample'
import type { VolumeEstimate, VolumeEvidence, VolumeQuantity } from '@/lib/forestry/timberVolume/types'
import type { VriPieceResult } from '@/lib/forestry/timberVolume/vriArea'
import { VRI_BASELINE_RULES, type VriVolumeRules } from '@/lib/forestry/vriVolume'
import { rasterSource } from '@/lib/rasterSources/catalogue'
import { readSourceWindows } from '@/lib/rasterSources/read'
import type { RasterSource } from '@/lib/rasterSources/types'
import { shapeBounds, type RasterWindow } from '@/lib/rasterSources/window'

export interface FieldOptions extends CompileOptions {
  /** What a file of plot volumes measures; trees are always compiled to gross merchantable. */
  plotQuantity: VolumeQuantity
  /** Fill missing heights from the file's own measured trees (a Curtis curve per species group). */
  estimateHeights: boolean
}
export const FIELD_DEFAULTS: FieldOptions = {
  design: { kind: 'fixed', areaHa: 0.04 },
  bec: 'SBS',
  minDbhCm: 12.5,
  topDibCm: 10,
  stumpM: 0.3,
  plotQuantity: 'unknown',
  estimateHeights: true,
}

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
  /** Field plots or measured trees brought for the area, and how to compile them. */
  const [field, setField] = useState<{ name: string; file: FieldFile } | null>(null)
  const [fieldOptions, setFieldOptions] = useState<FieldOptions>(FIELD_DEFAULTS)
  /** The quantity the best figure must measure. */
  const [target, setTarget] = useState<VolumeQuantity>('net-inventory')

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
  const { vri, result: vriResult } = useAreaVolume(area?.shape ?? null, areaKey, rules)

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
  const fieldCompiled = useMemo(() => {
    if (field?.file.kind !== 'trees') return null
    const heights = fieldOptions.estimateHeights ? fillHeights(field.file.trees) : null
    return { ...compileTrees(heights?.trees ?? field.file.trees, fieldOptions), heights }
  }, [field, fieldOptions])
  /** Each plot's m³/ha, its place, and the quantity they measure. */
  const fieldPlots = useMemo(() => {
    if (!field) return null
    if (field.file.kind === 'plots')
      return {
        plots: field.file.plots,
        quantity: fieldOptions.plotQuantity,
        definition: `${field.file.volumeColumn} from ${field.name}, as its compiler defines it`,
      }
    return {
      plots: fieldCompiled!.plots.map((p) => ({ id: p.id, lonLat: p.lonLat, m3ha: p.merchM3ha })),
      quantity: 'gross-merchantable' as VolumeQuantity,
      definition: `Gross merchantable volume of live trees ${fieldOptions.minDbhCm} cm DBH and up, ${fieldOptions.stumpM * 100} cm stump to a ${fieldOptions.topDibCm} cm top, BC taper (Kozak 2002 BEC, FAIBBase); no decay, waste or breakage deducted${fieldCompiled?.heights?.filled ? `; ${fieldCompiled.heights.filled} heights estimated from the file's measured trees` : ''}`,
    }
  }, [field, fieldCompiled, fieldOptions])

  const results = useMemo(() => {
    if (!area)
      return {
        estimates: [] as VolumeEstimate[],
        comparisons: [] as { estimate: VolumeEstimate; common: CommonFootprint }[],
        fieldNotes: [] as string[],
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
    const fieldNotes: string[] = []
    if (field && fieldPlots) {
      const inside = plotsInside(fieldPlots.plots, area.shape)
      const placed = inside.filter((p) => p.lonLat)
      if (inside.length < fieldPlots.plots.length)
        fieldNotes.push(`${fieldPlots.plots.length - inside.length} plots lie outside this area and are left out.`)
      if (placed.length < inside.length)
        fieldNotes.push(`${inside.length - placed.length} plots have no coordinates: they count as in the area.`)
      const meta = { quantity: fieldPlots.quantity, definition: fieldPlots.definition, source: field.name }
      const areaHa = albersArea(toAlbers(area.shape)) / SQ_M_PER_HA
      const mean = plotMeanEstimate(
        inside.map((p) => p.m3ha),
        areaHa,
        { ...meta, label: `${field.name}: ${inside.length} field plots` },
      )
      if (mean) estimates.push(mean)
      else fieldNotes.push('Fewer than two plots in this area: no plot estimate.')
      // Each map with a value at the plots, corrected by them.
      const maps: { estimate: VolumeEstimate; at: (ll: [number, number]) => number | null }[] = []
      if (vriResult) maps.push({ estimate: vriResult.estimate, at: (ll) => vriValueAt(vriResult.pieces, ll) })
      for (const side of rasterSide)
        if (side.estimate.evidence !== 'scenario')
          maps.push({ estimate: side.estimate, at: (ll) => rasterValueAt(side.windows, ll, { scale: side.scale }) })
      for (const m of maps) {
        const { estimate, why } = mapCorrectedEstimate(
          placed.map((p) => ({ m3ha: p.m3ha, map: m.at(p.lonLat!) })),
          m.estimate,
          { ...meta, label: '' },
        )
        if (estimate) estimates.push(estimate)
        else if (why && placed.length >= 2) fieldNotes.push(`Not corrected by the plots: ${why}.`)
      }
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
    return { estimates, comparisons, fieldNotes }
  }, [area, vriResult, rasters, rasterReads, layers, biomass, biomassRead.value, cci, field, fieldPlots])

  const best = useMemo(() => bestAvailable(results.estimates, { target }), [results.estimates, target])
  const setAside = useMemo(
    () => results.estimates.map((e) => setAsideReason(e, target)).filter((r): r is string => r !== null),
    [results.estimates, target],
  )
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
    const added: string[] = []
    // A CSV of trees or plot volumes is field data; any other CSV goes on as a GIS file.
    const rest: File[] = []
    for (const f of files) {
      if (!/\.(csv|txt)$/i.test(f.name)) {
        rest.push(f)
        continue
      }
      try {
        const file = readFieldFile(await f.text())
        setField({ name: f.name, file })
        added.push(
          file.kind === 'trees'
            ? `${file.trees.length} measured trees from ${f.name}`
            : `${file.plots.length} plot volumes from ${f.name}`,
        )
      } catch {
        rest.push(f)
      }
    }
    const read = await readGeoFiles(rest)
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
    vri,
    vriPieces: (vriResult?.pieces ?? []) as VriPieceResult[],
    biomassRead,
    rasterReads,
    fileSource,
    ...results,
    best,
    setAside,
    field,
    setField,
    fieldOptions,
    setFieldOptions,
    fieldCompiled,
    fieldPlots,
    target,
    setTarget,
    states,
  }
}

export type TimberVolumeState = ReturnType<typeof useTimberVolume>
