import type { Dispatch, SetStateAction } from 'react'
import { Check, Download, Eraser, Layers, Maximize, PenLine, Undo2, Upload, X } from 'lucide-react'
import type { MapTableController } from '@/components/map/useMapTable'
import type { ToolbarAction } from '@/components/ui/responsive-toolbar'
import { downloadText } from '@/lib/download'
import { InventoryToolbar } from './InventoryToolbar'
import { inventoryCsv, inventoryExport, standCsv, type EstimatedTree, type summarizeInventory } from './summary'
import { reviewManifest } from './reviews'
import type { InventoryData, InventoryRules, TreeReview } from './types'
import type { InventoryPolygon } from './geometry'
interface Props {
  drawing: boolean
  setDrawing: Dispatch<SetStateAction<boolean>>
  setVertices: Dispatch<SetStateAction<[number, number][]>>
  setMessage: (s: string) => void
  vertices: [number, number][]
  finish: () => void
  file: (file: File, kind: 'polygon' | 'reviews') => Promise<void>
  custom: InventoryPolygon | null
  setCustom: (p: InventoryPolygon | null) => void
  setAreaId: (id: string) => void
  setSelected: (id: string) => void
  fit: () => void
  rows: EstimatedTree[]
  data: InventoryData
  rules: InventoryRules
  polygon: InventoryPolygon | null
  reviews: Record<string, TreeReview>
  totals: ReturnType<typeof summarizeInventory>
  /** Map-pane tools that share the row, such as the points pane and the table. */
  table: MapTableController
  tools: ToolbarAction[]
}
/** Area, import and export actions above the crown map, in display order. */
export function InventoryActions({
  drawing,
  setDrawing,
  setVertices,
  setMessage,
  vertices,
  finish,
  file,
  custom,
  setCustom,
  setAreaId,
  setSelected,
  fit,
  rows,
  data,
  rules,
  polygon,
  reviews,
  totals,
  table,
  tools,
}: Props) {
  return (
    <InventoryToolbar
      table={table}
      status={drawing && <span role="status">{vertices.length} vertices · click the map</span>}
      actions={[
        ...tools,
        {
          id: 'draw',
          label: drawing ? 'Cancel drawing' : 'Draw polygon',
          icon: drawing ? X : PenLine,
          iconOrder: 9,
          menuOrder: 21,
          variant: drawing ? 'default' : 'outline',
          onSelect: () => {
            setDrawing(!drawing)
            setVertices([])
            setMessage('')
          },
        },
        drawing && {
          id: 'finish',
          label: 'Finish polygon',
          icon: Check,
          variant: 'default',
          iconOrder: 14,
          menuOrder: 22,
          disabled: vertices.length < 3,
          onSelect: finish,
        },
        drawing && {
          id: 'undo',
          label: 'Undo vertex',
          icon: Undo2,
          iconOrder: 8,
          menuOrder: 18,
          disabled: !vertices.length,
          onSelect: () => setVertices((v) => v.slice(0, -1)),
        },
        {
          id: 'boundary',
          label: 'Import boundary',
          icon: Upload,
          menuOrder: 5,
          file: {
            label: 'Import inventory polygon',
            accept: '.json,.geojson',
            onFiles: ([picked]) => void file(picked, 'polygon'),
          },
        },
        !!custom && {
          id: 'clear',
          label: 'Clear polygon',
          icon: Eraser,
          menuOrder: 3,
          onSelect: () => {
            setCustom(null)
            setAreaId('all')
            setSelected('')
          },
        },
        { id: 'fit', label: 'Fit area', icon: Maximize, iconOrder: 2, menuOrder: 11, onSelect: fit },
        {
          id: 'layers',
          label: 'Import data layers',
          icon: Layers,
          variant: 'ghost',
          menuOrder: 2,
          to: '/dev/lidar/data/',
        },
        {
          id: 'export',
          label: 'Export',
          icon: Download,
          iconOrder: 7,
          items: [
            { type: 'label', id: 'scope', label: 'Candidates in this selection' },
            {
              id: 'tree-csv',
              label: 'Tree CSV',
              onSelect: () => downloadText(inventoryCsv(rows), 'tree-inventory.csv', 'text/csv'),
            },
            {
              id: 'stand-csv',
              label: 'Stand CSV',
              onSelect: () => downloadText(standCsv(rows, totals.covered_ha), 'inventory-stand-table.csv', 'text/csv'),
            },
            {
              id: 'geojson',
              label: 'GeoJSON',
              onSelect: () =>
                downloadText(
                  JSON.stringify(inventoryExport(data, rows, rules, polygon)),
                  'tree-inventory.geojson',
                  'application/geo+json',
                ),
            },
            { type: 'separator', id: 'reviews-separator' },
            {
              id: 'reviews',
              label: 'Save reviews',
              onSelect: () =>
                downloadText(
                  JSON.stringify(reviewManifest(data, reviews)),
                  'tree-inventory-reviews.json',
                  'application/json',
                ),
            },
          ],
        },
        {
          id: 'reviews',
          label: 'Import reviews',
          icon: Upload,
          menuOrder: 1,
          file: {
            label: 'Import inventory reviews',
            accept: '.json',
            onFiles: ([picked]) => void file(picked, 'reviews'),
          },
        },
      ]}
    />
  )
}
