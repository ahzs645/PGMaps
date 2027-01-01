import { useMemo } from 'react'
import { Eye, FileImage, Layers3, SlidersHorizontal } from 'lucide-react'
import { resolveContinuousScale } from '@pgmaps/geo-toolkit/scales'
import { TextButton } from '@/components/ui/text-button'
import { ActionMenu, type ActionMenuItem } from '@/components/ui/action-menu'
import { supportsOrthophoto } from './overview/location/orthophoto'
import { ScaleBar } from './DisplayControls'
import { TILE_METRICS } from './tileMetrics'
import { hasBackdrop, type BackdropKey } from './overlays/backdrop'
import type { SceneController } from './useScene'
import { num } from './viewState'

const layers = [
  ['rgb', 'Survey RGB'],
  ['orthophoto', 'Local orthophoto'],
  ['ground', 'Ground elevation · shaded'],
  ['dtm', 'Terrain · ground residual'],
  ['dsm', 'Surface · normalized'],
  ['chm', 'Canopy height'],
  ['tiles', 'Structural tiles'],
] as const

export function SceneLayers({ c, onStyles }: { c: SceneController; onStyles: () => void }) {
  const { cloud, s, patch, backdrop } = c
  const points = s.mode === 'points'
  const available = layers.filter(([key]) => hasBackdrop(cloud, key, c.photo))
  const choose = (key: BackdropKey | null) => {
    if (key && c.camera.elevation <= 0) c.setCamera({ ...c.camera, elevation: 28 })
    patch({ sheet: key, hidePoints: false })
  }
  const item = (id: string, label: string, checked: boolean, onSelect: () => void): ActionMenuItem => ({
    id,
    label,
    checked,
    onSelect,
    keepOpen: true,
  })
  const metric = TILE_METRICS.find((m) => m.key === s.metric)
  return (
    <ActionMenu
      label="Scene layers"
      trigger={<Layers3 className="size-4" />}
      align="end"
      width={256}
      triggerClassName={
        'flex size-9 items-center justify-center rounded-lg border border-white/15 text-white shadow touch:size-11 ' +
        (s.hull || (points && s.sheet) ? 'bg-teal-700' : 'bg-[#102534]/95 hover:bg-slate-700')
      }
      items={[
        { type: 'label', id: 'vis', label: 'Visible in 3D' },
        points &&
          !!backdrop &&
          item('cloud', 'Point cloud', !s.hidePoints, () => {
            c.setRuler(null)
            c.setPicked(null)
            patch({ hidePoints: !s.hidePoints })
          }),
        item('hull', 'Convex hull of loaded returns', s.hull, () => patch({ hull: !s.hull })),
        item('grid', '10 m grid', s.grid, () => patch({ grid: !s.grid })),
        item('depth', 'Eye-dome lighting', s.edl, () => patch({ edl: !s.edl })),
        ...(points && available.length
          ? [
              { type: 'separator' as const, id: 'break' },
              { type: 'label' as const, id: 'sheets', label: 'Sheet below the points' },
              { id: 'none', label: 'None', checked: !s.sheet, radio: true, onSelect: () => choose(null) },
              ...available.map(([key, label]) => ({
                id: key,
                label: key === 'tiles' ? 'Tiles · ' + metric?.label : label,
                radio: true,
                checked: s.sheet === key,
                onSelect: () => choose(key),
              })),
            ]
          : []),
        points &&
          supportsOrthophoto(cloud) && {
            id: 'attach-image',
            label: c.photo ? 'Manage orthophoto…' : 'Open orthophoto…',
            icon: <FileImage className="size-4" />,
            onSelect: () => c.setPhotoOpen(true),
          },
        { type: 'separator', id: 'style-sep' },
        { id: 'style', label: 'Display settings', icon: <SlidersHorizontal className="size-4" />, onSelect: onStyles },
      ]}
    />
  )
}

export function SheetLegend({ c }: { c: SceneController }) {
  const { backdrop, patch, s } = c
  const scale = useMemo(
    () => backdrop?.domain && resolveContinuousScale({ domain: backdrop.domain, colors: backdrop.colors }),
    [backdrop],
  )
  if (!backdrop) return null
  return (
    <div
      className={'max-w-[220px] text-[11px]' + (s.hidePoints ? '' : ' mt-2 border-t border-white/20 pt-1.5')}
      title={backdrop.note}
    >
      <span className="block font-semibold">
        {backdrop.label}
        {backdrop.unit ? ' · ' + backdrop.unit : ''}
      </span>
      {scale && backdrop.domain && (
        <ScaleBar gradient={scale.gradient} domain={backdrop.domain} format={(n) => num(n, 3)} />
      )}
      {backdrop.caption && <p className="mt-0.5 text-[10px] leading-snug text-slate-200">{backdrop.caption}</p>}
      <div className="mt-1 flex items-center justify-between gap-2 text-[10px] text-slate-200">
        <span>Flat sheet · {num(backdrop.valid)} cells</span>
        <TextButton
          className="pointer-events-auto inline-flex items-center gap-1 rounded-sm px-1 py-0.5 text-teal-200 hover:bg-white/10"
          onClick={() => patch({ hidePoints: !s.hidePoints })}
        >
          <Eye className="size-3" />
          {s.hidePoints ? 'Show points' : 'Hide points'}
        </TextButton>
      </div>
    </div>
  )
}
