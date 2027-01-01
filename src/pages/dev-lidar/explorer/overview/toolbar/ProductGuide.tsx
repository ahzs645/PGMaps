import { ArrowRight, Boxes, Grid2X2, Layers3, Mountain } from 'lucide-react'
import { useId, useMemo, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { PanelDialog } from '@/components/ui/dialog-shell'
import { ResultRow } from '@/components/ui/result-list'
import type { ExplorerView } from '../../ExplorerViews'
import { TILE_METRICS, TILE_SIZE_M } from '../../tileMetrics'
import type { SceneController } from '../../useScene'
import { HOME, num } from '../../viewState'
import { surveyGrids } from './choices'

interface ProductAction {
  id: string
  label: string
  icon: ReactNode
  detail: string
  onSelect: () => void
}

/** The direct menu and the guide must open the same products, regardless of the active point filters. */
export function useSurveyProducts(c: SceneController, open: (view: ExplorerView) => void) {
  const { cloud } = c
  const grids = useMemo(() => surveyGrids(cloud), [cloud])
  const actions: ProductAction[] = grids.map(({ key, label, detail }) => ({
    id: key,
    label,
    detail,
    icon: <Mountain className="size-4" />,
    onSelect: () => {
      open('points')
      c.setRuler(null)
      if (c.camera.elevation <= 0) c.setCamera({ ...c.camera, elevation: HOME.elevation })
      c.patch({ sheet: key, hidePoints: true })
    },
  }))
  if (cloud.voxels) {
    actions.push({
      id: 'counts',
      label: 'Source voxels',
      detail:
        num(cloud.voxels.ids.length) +
        ' occupied cubes with ' +
        num(cloud.voxels.summary.voxel_size_m[0], 3) +
        ' m sides. Counts show returns per cube. Heights start at the local terrain surface. Gaps have unknown coverage.',
      icon: <Boxes className="size-4" />,
      onSelect: () => open('counts'),
    })
  }
  if (cloud.tiles?.length) {
    actions.push({
      id: 'tiles',
      label: 'Tile metrics',
      detail:
        cloud.tiles.length +
        ' squares of ' +
        TILE_SIZE_M +
        ' m per side. Explore ' +
        TILE_METRICS.length +
        ' structural measurements and compare tree estimates from ForestMamba and SegmentAnyTree.',
      icon: <Grid2X2 className="size-4" />,
      onSelect: () => open('tiles'),
    })
  }
  return { actions, hasGrids: grids.length > 0 }
}

export function ProductGuide({
  actions,
  hasGrids,
  portal,
  openLayers,
  close,
}: {
  actions: ProductAction[]
  hasGrids: boolean
  portal: HTMLElement | null
  openLayers: () => void
  close: () => void
}) {
  const prefix = useId()
  return (
    <PanelDialog
      portalContainer={portal}
      title="Survey products"
      subtitle="3Dtrees processed the full survey. Point filters leave these products unchanged."
      size="md"
      onOpenEffect={() => undefined}
      onClose={close}
      bodyClassName="space-y-3 text-sm leading-relaxed"
    >
      {hasGrids && (
        <p>
          Open a grid to inspect individual cells on a flat sheet. Choose <strong>Show points</strong> to see the loaded
          returns above it.
        </p>
      )}
      <div className="divide-y overflow-hidden rounded-lg border">
        {actions.map(({ id, label, icon, detail, onSelect }) => (
          <ResultRow
            key={id}
            title={label}
            leading={icon}
            meta={<span id={prefix + id}>{detail}</span>}
            trailing={<ArrowRight aria-hidden className="size-4" />}
            aria-label={'Open ' + label}
            aria-describedby={prefix + id}
            aria-pressed={undefined}
            accent="teal"
            onClick={() => {
              close()
              onSelect()
            }}
          />
        ))}
      </div>
      {hasGrids && (
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            close()
            openLayers()
          }}
        >
          <Layers3 aria-hidden />
          Compare in Raster layers
        </Button>
      )}
    </PanelDialog>
  )
}
