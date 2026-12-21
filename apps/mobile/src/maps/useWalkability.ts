import { readWalkabilityLink, writeWalkabilityModel } from '@/maps/pgdata/walkabilityLink'
import { useEffect, useMemo, useState } from 'react'
import { optionsForHeatmapVariant, WALKABILITY_SCORE_FIELDS } from '@/maps/pgdata/walkabilityFactors'
import { WALKABILITY_HEATMAP_MANIFEST_PATH } from '@/maps/pgdata/walkabilityMiBands'
import {
  createReportFidelityWalkabilitySurfaceTuning,
  encodeWalkabilitySurfaceTuning,
  type WalkabilitySurfaceTuning,
} from '@/maps/scorebuilder/lib/walkabilitySurface'
import { gridFeatures, gridInputs, liveGrid } from '../projects/walkability'
import { reader } from './source'

export type GridPreset = { key: string; label: string; config: Record<string, boolean>; area_buffer_m: number }

export function presetTuning(preset: GridPreset) {
  return {
    ...createReportFidelityWalkabilitySurfaceTuning(),
    options: optionsForHeatmapVariant({ config: preset.config, areaBufferM: preset.area_buffer_m }),
  }
}

export function walkabilityLink(
  url: string,
  choice: number,
  enabled: boolean,
  preset?: string,
  tuning?: WalkabilitySurfaceTuning,
) {
  const page = new URL(url)
  page.searchParams.set('walkability', Object.keys(WALKABILITY_SCORE_FIELDS)[choice] ?? 'balanced')
  page.searchParams.set('walkabilityMode', enabled ? 'heatmap' : 'community')
  if (enabled && preset) page.searchParams.set('walkabilityHeatmap', preset)
  writeWalkabilityModel(page.searchParams, enabled ? tuning : undefined)
  return page.toString()
}

// Only the preset names and combinations come over the wire. Reuse Field's
// packed study masks and project editor for every grid, including custom ones.
export function useWalkability(active: boolean, visible: boolean, link?: URLSearchParams) {
  const initial = useMemo(() => (link ? readWalkabilityLink(link) : undefined), [link])
  const [last, remember] = useState(link)
  const [enabled, toggle] = useState(initial?.enabled ?? true)
  const [edit, update] = useState(initial?.tuning)
  const [presets, setPresets] = useState<GridPreset[]>()
  if (last !== link) {
    remember(link)
    toggle(initial?.enabled ?? true)
    update(initial?.tuning)
  }
  const source = presets?.find((preset) => preset.key === initial?.variant)
  const tuning = useMemo(
    () => edit ?? (source ? presetTuning(source) : createReportFidelityWalkabilitySurfaceTuning()),
    [edit, source],
  )
  const [grid, setGrid] = useState<{ tuning: WalkabilitySurfaceTuning; data?: GeoJSON.FeatureCollection }>()
  const inputs = useMemo(() => (active && enabled ? gridInputs() : undefined), [active, enabled])
  useEffect(() => {
    if (!active || !visible || presets) return
    const controller = new AbortController()
    void reader(controller.signal)
      .json<{ variants: GridPreset[] }>(WALKABILITY_HEATMAP_MANIFEST_PATH)
      .then(({ variants }) => {
        if (!controller.signal.aborted) setPresets(variants)
      })
      .catch(() => {
        if (!controller.signal.aborted) setPresets([])
      })
    return () => controller.abort()
  }, [active, visible, presets])
  useEffect(() => {
    if (!inputs || !visible || grid?.tuning === tuning) return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      void liveGrid(inputs, tuning, controller.signal)
        .then((value) => {
          if (!controller.signal.aborted) setGrid({ tuning, data: gridFeatures(value) })
        })
        .catch(() => {
          if (!controller.signal.aborted) setGrid({ tuning })
        })
    }, 100)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [inputs, visible, tuning, grid])
  if (!active) return undefined
  const token = encodeWalkabilitySurfaceTuning(tuning, true)
  const preset = presets?.find((item) => encodeWalkabilitySurfaceTuning(presetTuning(item)) === token)
  const pending = enabled && grid?.tuning !== tuning
  return {
    enabled,
    toggle,
    tuning,
    update,
    presets,
    preset,
    pending,
    failed: enabled && !pending && !grid?.data,
    data: enabled ? grid?.data : undefined,
    webLink: (url: string, choice: number) => walkabilityLink(url, choice, enabled, preset?.key, tuning),
  }
}
