import { useEffect, useState } from 'react'
import { ToolState } from '@/lib/state/web/ToolState'
import type { CreateAction } from '@/components/map/mini-apps/display'
import { FieldNotesLayer } from './FieldNotesLayer'
import { FieldNotesPanel } from './FieldNotesPanel'
import { useFieldCommands } from './useFieldCommands'

interface Props {
  request: { action: CreateAction }
  show: boolean
  onEditing(editing: boolean): void
}

function Notebook({ request, show, onEditing }: Props) {
  const { editing, start } = useFieldCommands()
  const [closed, setClosed] = useState<Props['request']>()
  useEffect(() => {
    start(request.action)
  }, [request, start])
  useEffect(() => {
    onEditing(editing)
  }, [editing, onEditing])
  return (
    <>
      {(show || editing) && <FieldNotesLayer />}
      {(closed !== request || editing) && (
        <aside
          data-map-chrome=""
          aria-label="Field editor"
          className="absolute left-2 top-16 md:top-2 z-30 h-[42%] w-[min(22rem,calc(100%-1rem))] overflow-hidden rounded-xl border bg-background text-foreground shadow-lg md:h-[calc(100%-5rem)] md:max-w-[48%]"
        >
          <FieldNotesPanel embedded back={() => setClosed(request)} />
        </aside>
      )}
    </>
  )
}

// Keep one registry for the life of this map, including while its panel is closed.
export default function MiniFieldOverlay(props: Props) {
  return (
    <ToolState>
      <Notebook {...props} />
    </ToolState>
  )
}
