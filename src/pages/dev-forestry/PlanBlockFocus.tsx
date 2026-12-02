import { useMemo, useRef, useEffect } from 'react'
import { Focus } from 'lucide-react'

import { useMapContextMenuActions, type MapContextMenuAction } from '@/components/ui/map-context-menu'
import { blockAtPoint } from './blockFocus'
import type { TargetPolygon } from './types'

/**
 * The plan's right-click *Focus on <block>*: on a block, the map's menu offers to make it the block in hand (select
 * it, which every block picker then defaults to through `reviewerBlockId`) and frame it on the plan. It is a menu
 * entry, never a click handler, so a plain click keeps whatever it does (moving the road view while it is open,
 * `PlanClickToMove`). Mounted in the plan only: the road view's map has no menu (`essentials={false}`), its camera
 * belongs to the drive.
 */
export function PlanBlockFocus({
  targets,
  onFocus,
  unavailable,
}: {
  targets: readonly TargetPolygon[]
  onFocus: (blockId: string) => void
  /** Why focusing is not possible right now (a drawing or a pick holds the plan), shown on the greyed entry. */
  unavailable?: string | null
}) {
  // The menu reads the entry when it opens: refs keep the action stable while the scene changes under it.
  const latest = useRef({ targets, onFocus, unavailable })
  useEffect(() => {
    latest.current = { targets, onFocus, unavailable }
  })
  const actions = useMemo<MapContextMenuAction[]>(
    () => [
      {
        id: 'visuals-focus-block',
        label: 'Focus on block',
        icon: Focus,
        at: (point) => {
          const blocks = latest.current.targets.filter((target) => target.role === 'block')
          const block = blockAtPoint(blocks, [point.lng, point.lat])
          if (!block) return null
          const reason = latest.current.unavailable
          return {
            label: `Focus on ${block.name}`,
            description: reason ?? 'Select it and frame it on the plan',
            disabled: !!reason,
          }
        },
        onSelect: (point) => {
          const blocks = latest.current.targets.filter((target) => target.role === 'block')
          const block = blockAtPoint(blocks, [point.lng, point.lat])
          if (block && !latest.current.unavailable) latest.current.onFocus(block.id)
        },
      },
    ],
    [],
  )
  useMapContextMenuActions(actions)
  return null
}
