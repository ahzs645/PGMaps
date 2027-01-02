import { useMemo } from 'react'
import { Eye } from 'lucide-react'
import { resolveContinuousScale } from '@pgmaps/geo-toolkit/scales'
import { TextButton } from '@/components/ui/text-button'
import { ScaleBar } from './DisplayControls'
import type { SceneController } from './useScene'
import { num } from './viewState'

/** Reference sheets drawn flat under the scene, one at a time. */
export const SHEETS = [
  ['rgb', 'Survey RGB'],
  ['orthophoto', 'Local orthophoto'],
  ['ground', 'Ground elevation · shaded'],
  ['dtm', 'Terrain · ground residual'],
  ['dsm', 'Surface · normalized'],
  ['chm', 'Canopy height'],
  ['tiles', 'Structural tiles'],
] as const

export function SheetLegend({ c }: { c: SceneController }) {
  const { backdrop, pointsShown } = c
  const scale = useMemo(
    () => backdrop?.domain && resolveContinuousScale({ domain: backdrop.domain, colors: backdrop.colors }),
    [backdrop],
  )
  if (!backdrop) return null
  return (
    <div
      className={'max-w-[220px] text-[11px]' + (c.shownKinds.length ? ' mt-2 border-t border-border pt-1.5' : '')}
      title={backdrop.note}
    >
      <span className="block font-semibold">
        {backdrop.label}
        {backdrop.unit ? ' · ' + backdrop.unit : ''}
      </span>
      {scale && backdrop.domain && (
        <ScaleBar gradient={scale.gradient} domain={backdrop.domain} format={(n) => num(n, 3)} />
      )}
      {backdrop.caption && <p className="mt-0.5 text-[10px] leading-snug text-muted-foreground">{backdrop.caption}</p>}
      <div className="mt-1 flex items-center justify-between gap-2 text-[10px] text-muted-foreground">
        <span>Flat sheet · {num(backdrop.valid)} cells</span>
        <TextButton
          className="pointer-events-auto inline-flex items-center gap-1 rounded-sm px-1 py-0.5 text-foreground hover:bg-accent"
          onClick={() => c.toggleLayer('points')}
        >
          <Eye className="size-3" />
          {pointsShown ? 'Hide points' : 'Show points'}
        </TextButton>
      </div>
    </div>
  )
}
