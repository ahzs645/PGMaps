import { useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { bestOverlaps, type CorePoints } from './pointIndex'
import type { InventoryData, InventoryTree, TreeAttributes } from './types'

export function InventoryMatches({
  core,
  tree,
  data,
  compare,
  visible,
}: {
  core: CorePoints
  tree: InventoryTree
  data: InventoryData
  compare: (peer: TreeAttributes) => void
  visible: (peer: TreeAttributes) => boolean
}) {
  const [open, setOpen] = useState(false)
  const matches = useMemo(() => (open ? bestOverlaps(core, tree, data.crowns.features) : []), [core, tree, data, open])
  return (
    <div className="mb-2 text-xs">
      <Button variant="outline" size="sm" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? 'Hide shared returns' : 'Compare by shared returns'}
      </Button>
      {open && (
        <div className="mt-2 space-y-1">
          <p>
            Best overlap per method for #{tree.properties.label} in {core.chunk}. Each percentage is shared returns
            divided by all distinct returns at least 2 m high in the pair.
          </p>
          {matches.length === 0 && <p>No shared canopy returns in another method.</p>}
          {matches.map(({ peer, shared, iou, groups }) => {
            const enabled = visible(peer)
            return (
              <button
                key={peer.id}
                disabled={!enabled}
                className="block w-full rounded border p-2 text-left hover:bg-muted disabled:opacity-60"
                onClick={() => compare(peer)}
              >
                <span className="font-medium">
                  {peer.method} #{peer.label} · {(iou * 100).toFixed(1)}%
                </span>
                <span className="block">
                  {shared.toLocaleString('en-CA')} shared {groups > 1 && ' · ' + groups + ' groups ≥20%'}
                  {!enabled && ' · Outside filters'}
                </span>
              </button>
            )
          })}
          <p>
            Groups count candidates each holding at least 20% of this selection. A match may cover only part of a crown.
            Reviews stay with their original IDs.
          </p>
        </div>
      )}
    </div>
  )
}
