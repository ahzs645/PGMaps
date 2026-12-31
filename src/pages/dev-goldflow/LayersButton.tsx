import { Layers } from 'lucide-react'
import { ToggleRow } from '@/components/ui/toggle-row'
import { ToolbarPopover } from '@/components/ui/toolbar-popover'

/** Switches for what a map shows. `off` holds the ids switched off, so anything new starts on. */
export function LayersButton({
  layers,
  off,
  onOff,
}: {
  layers: readonly { id: string; label: string }[]
  off: readonly string[]
  onOff: (off: readonly string[]) => void
}) {
  return (
    <ToolbarPopover
      label="Layers"
      icon={<Layers className="size-4" aria-hidden />}
      align="end"
      width={240}
      buttonSize="sm"
    >
      <div className="space-y-1.5 p-2.5">
        {layers.map(({ id, label }) => {
          const on = !off.includes(id)
          return (
            <ToggleRow
              key={id}
              label={label}
              active={on}
              onClick={() => onOff(on ? [...off, id] : off.filter((each) => each !== id))}
            />
          )
        })}
      </div>
    </ToolbarPopover>
  )
}
