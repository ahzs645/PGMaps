import type { ReactNode } from 'react'
import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'

export function ClosePanel({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button size="icon-xs" variant="ghost" className="shrink-0" aria-label={label} title={label} onClick={onClick}>
      <X />
    </Button>
  )
}

/**
 * The scene with its panels. A tool is a card on the scene's own background, and the plot fits in what is left, so a
 * card never covers the returns it works on. Layers docks at the right, or under the scene where that is too narrow.
 */
export function SceneStage({
  children,
  tool,
  toolHidden,
  side = 'bottom',
  layers,
}: {
  children: ReactNode
  tool?: ReactNode
  /** Keep the tool and its drafts while another panel has its place. */
  toolHidden?: boolean
  side?: 'right' | 'bottom'
  layers: ReactNode
}) {
  return (
    <div className="lidar-panels flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="lidar-panels-row flex min-h-0 min-w-0 flex-1" data-layers={!!layers || undefined}>
        <div
          className="lidar-tool-row flex min-h-0 min-w-0 flex-1 bg-[#0b1821]"
          data-side={tool && !toolHidden ? side : undefined}
        >
          <div className="lidar-scene flex min-h-0 min-w-0 flex-1 flex-col">{children}</div>
          {tool && (
            <div className="lidar-tool-card flex min-h-0 min-w-0 p-2" hidden={toolHidden}>
              {tool}
            </div>
          )}
        </div>
        {layers && <div className="lidar-layers-pane flex min-h-0 min-w-0 flex-col border-l">{layers}</div>}
      </div>
    </div>
  )
}
