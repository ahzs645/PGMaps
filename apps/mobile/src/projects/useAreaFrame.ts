import { useMemo, useState } from 'react'
import { Keyboard } from 'react-native'
import { cameraFor } from '@/lib/mapApps/places'
import type { AreaExplorerFocusView } from '@/lib/projectAreaExplorer'
import { fillTemplate, type AreaRow } from '@/maps/project-areas/areaModel'
import { focusViews, focusLegend } from '@/maps/project-areas/focusLegendModel'
import { useFocusTiles } from '@/maps/project-areas/useFocusTiles'
import { useLiveAction } from '../components/useLiveAction'
import type { ToolProps } from '../tools/registry'
import { readOutline, readIndex, focusGround } from './areaReader'
import type { Frame } from './sources'

export type AreaFocus = {
  row: AreaRow
  view: AreaExplorerFocusView
  answer: ReturnType<typeof useFocusTiles>
  sections: ReturnType<typeof focusLegend>['sections']
  notes: string[]
  change(view: AreaExplorerFocusView): void
  retry(): void
}

/** A map tap and a table/list pick share one area and camera. Changing the
 * focus colouring reuses the full outline, the tile index and its overlay. */
export function useAreaFrame(frame: Frame | undefined, host: ToolProps) {
  // A drilled operating area must not erase the parent business area.
  const [selections, select] = useState<Record<string, { id: string; revision: number } | undefined>>({})
  const [picked, pick] = useState<{ id: string; view: AreaExplorerFocusView }>()
  const entry = frame?.layers.find((layer) => layer.area)
  const panel = entry?.area
  const level = panel?.level
  const selection = level && selections[level.id]
  const selectArea = useLiveAction((id?: string) => {
    const row = panel?.rows.findIndex((r) => r.id === id)
    if (!level) return
    if (!id || row === undefined || row < 0) {
      select((s) => ({ ...s, [level.id]: undefined }))
      return
    }
    const shape = entry?.source?.features[row]?.geometry
    if (!shape) return
    const target = cameraFor(shape)
    if (!target) return
    Keyboard.dismiss()
    select((s) => ({ ...s, [level.id]: { id, revision: 0 } }))
    host.reader?.focusArea(target, 'half')
    host.preview(target)
  })
  const index = selection ? panel?.rows.findIndex((r) => r.id === selection.id) : undefined
  const row = index !== undefined ? panel?.rows[index] : undefined
  const geometry = index !== undefined ? entry?.source?.features[index]?.geometry : null
  const shape = geometry?.type === 'Polygon' || geometry?.type === 'MultiPolygon' ? geometry : null
  const key = row && selection ? JSON.stringify([level?.id, selection]) : null
  const outline =
    row && level?.focus?.outline ? fillTemplate(level.focus.outline, [row.properties], { encode: true }) : null
  const answer = useFocusTiles(level?.focus, key, shape, outline, readOutline, readIndex, focusGround)
  const style = entry?.style.layer.id
  const retry = useLiveAction(() => {
    if (level && selection) select((s) => ({ ...s, [level.id]: { ...selection, revision: selection.revision + 1 } }))
  })
  const change = useLiveAction((view: AreaExplorerFocusView) => style && pick({ id: style, view }))
  const wanted = picked && picked.id === style ? picked.view : panel?.colour.focusView
  const { state, tiles } = answer
  // Business areas have a drill-down but no per-tile focus definition.
  const boundary = answer.shape ?? shape
  return useMemo(() => {
    if (!frame || !panel || !row || !boundary) return frame && { ...frame, selectArea }
    const view = focusViews(state).find((v) => v.value === wanted)?.value ?? 'tiles'
    const { focus } = panel.level
    const model = focus && focusLegend(focus, state, tiles, view)
    const areaFocus: AreaFocus = {
      row,
      view,
      change,
      retry,
      answer: { shape: boundary, state, tiles },
      sections: state.status === 'ready' && model ? model.sections : [],
      notes: model?.notes ?? [],
    }
    return { ...frame, selectArea, areaFocus }
  }, [frame, panel, row, boundary, state, tiles, wanted, change, retry, selectArea])
}
