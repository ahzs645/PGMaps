import { useState } from 'react'
import { CircleHelp, Layers3 } from 'lucide-react'
import type { ActionMenuItem } from '@/components/ui/action-menu'
import type { LayerFocus } from '../../extras/rowFocus'
import { supportsExtra } from '../../extras/extraCode'
import type { SceneExtras } from '../../extras/useSceneExtras'
import { rasterShown, referenceSheets, showRaster } from '../../layerActions'
import type { RasterStack } from '../../rasters/useRasterStack'
import type { LayerKind } from '../../sceneData'
import type { SceneController } from '../../useScene'
import { heading } from './choices'
import { Menu } from './Menu'
import { ProductGuide, useSurveyProducts } from './ProductGuide'

/**
 * Every grid of the plot, whichever way it was made. Choosing one turns it on or off, and its settings open in Layers.
 * The menu adds layers; it has no settings of its own.
 */
export function RasterMenu({
  c,
  rasters,
  extras,
  onRow,
  onOpen,
}: {
  c: SceneController
  rasters: RasterStack
  extras: SceneExtras
  onRow: (row: LayerFocus) => void
  /** The raster grids are made when they are first wanted. */
  onOpen: () => void
}) {
  const { cloud } = c
  const [trigger, setTrigger] = useState<HTMLSpanElement | null>(null)
  const [guide, setGuide] = useState<{ portal: HTMLElement | null } | null>(null)
  const show = (id: string) => {
    if (id === 'source') {
      extras.source.show(true)
      return onRow('source')
    }
    const sheet = rasters.sheets.find((s) => s.id === id)
    if (sheet) showRaster(c, rasters, sheet, true)
    onRow(id === 'tiles' ? 'tiles' : 'rasters')
  }
  const products = useSurveyProducts(c, show)
  const items: ActionMenuItem[] = []
  const stack = rasters.sheets.map(
    (sheet): ActionMenuItem => ({
      id: sheet.id,
      label: sheet.id === 'tiles' ? 'Tile metrics · ' + sheet.label : sheet.label,
      checked: rasterShown(c, sheet),
      onSelect: () => {
        if (rasterShown(c, sheet)) showRaster(c, rasters, sheet, false)
        else show(sheet.id)
      },
    }),
  )
  const flat = referenceSheets(c, rasters).map(
    (sheet): ActionMenuItem => ({
      id: 'sheet-' + sheet.key,
      label: sheet.name,
      checked: sheet.visible,
      onSelect: () => sheet.onVisibleChange(!sheet.visible),
    }),
  )
  if (stack.length || flat.length) items.push(heading('plot', 'Grids of this plot'), ...stack, ...flat)
  if (rasters.supported && !rasters.ready)
    items.push({ id: 'reading', label: 'Reading the grids…', disabled: true, onSelect: () => undefined })
  if (supportsExtra(cloud, 'source'))
    items.push({
      id: 'source',
      label: 'Source voxels · 0.5 m',
      checked: extras.source.visible,
      onSelect: () => (extras.source.visible ? extras.source.show(false) : show('source')),
    })
  items.push(heading('returns', 'Made from the filtered returns · ' + c.s.cell + ' m'))
  const grid = (kind: LayerKind, label: string) => {
    const visible = c.shownKinds.includes(kind)
    items.push({
      id: kind,
      label,
      checked: visible,
      onSelect: () => {
        c.toggleLayer(kind)
        if (!visible && (kind === 'voxels' || kind === 'surface')) onRow(kind)
      },
    })
  }
  grid('voxels', 'Voxels')
  grid('surface', 'Surface')
  if (products.actions.length)
    items.push(
      { type: 'separator', id: 'help' },
      {
        id: 'guide',
        label: 'About survey products',
        icon: <CircleHelp />,
        // Keep the dialog inside the expanded viewer's keyboard focus boundary.
        onSelect: () => setGuide({ portal: trigger?.closest<HTMLElement>('[data-fullscreen="true"]') ?? null }),
      },
    )
  return (
    <>
      <Menu
        end
        label="Raster"
        items={items}
        onOpenChange={(open) => {
          if (open) onOpen()
        }}
      >
        <Layers3 className="size-4" aria-hidden />
        <span ref={setTrigger} className="hidden [@container(min-width:30rem)]:inline">
          Raster
        </span>
      </Menu>
      {guide && (
        <ProductGuide
          {...products}
          portal={guide.portal}
          openLayers={() => onRow('rasters')}
          close={() => setGuide(null)}
        />
      )}
    </>
  )
}
