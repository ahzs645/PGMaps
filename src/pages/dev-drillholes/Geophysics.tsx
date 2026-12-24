import { useState } from 'react'
import { Magnet } from 'lucide-react'
import { FieldControls } from '@/components/raster-data/FieldControls'
import { FIELD_LOOK } from '@/components/raster-data/fieldLook'
import { useMyRasterSources } from '@/components/raster-data/myRasterSources'
import { RasterSourcePicker } from '@/components/raster-data/RasterSourcePicker'
import { useField } from '@/components/raster-data/useField'
import { InlineAlert } from '@/components/ui/map-panels'
import { ToggleRow } from '@/components/ui/toggle-row'
import { ToolbarPopover } from '@/components/ui/toolbar-popover'
import { rasterSource } from '@/lib/rasterSources/catalogue'
import type { RasterTheme } from '@/lib/rasterSources/types'
import type { LonLatBounds } from '@/lib/rasterSources/window'

const THEMES: readonly RasterTheme[] = ['geophysics']

/** The magnetic or gravity map under the holes: which one, how it is drawn, and whether it shows. */
export function useGeophysics() {
  const [on, setOn] = useState(false)
  const [id, setId] = useState('bc-magnetic')
  const [look, setLook] = useState(FIELD_LOOK)
  /** Where a grid someone just added is, for the map to go to. */
  const [goTo, setGoTo] = useState<LonLatBounds | null>(null)
  const mine = useMyRasterSources()
  const source = on ? rasterSource(id, mine.sources) : null
  const { loaded, loading, error } = useField(source, mine.filesFor(id))
  return {
    shown: on ? loaded : null,
    on,
    setOn,
    id,
    choose: (next: string) => {
      setId(next)
      setOn(true)
    },
    look,
    setLook,
    loading,
    error,
    goTo,
    setGoTo,
  }
}

export function GeophysicsButton({
  on,
  setOn,
  id,
  choose,
  look,
  setLook,
  loading,
  error,
  setGoTo,
}: ReturnType<typeof useGeophysics>) {
  return (
    <ToolbarPopover
      label="Geophysics"
      icon={<Magnet className="size-4" aria-hidden />}
      count={on ? 1 : 0}
      align="end"
      width={300}
      buttonSize="sm"
    >
      <div className="space-y-3 p-2.5">
        <ToggleRow label="Show under the holes" active={on} onClick={() => setOn(!on)} />
        <RasterSourcePicker themes={THEMES} value={id} onChange={choose} onFit={setGoTo} />
        {error && <InlineAlert tone="error">{error}</InlineAlert>}
        {loading && <p className="text-xs text-muted-foreground">Loading…</p>}
        {on && <FieldControls look={look} onLook={setLook} />}
      </div>
    </ToolbarPopover>
  )
}
