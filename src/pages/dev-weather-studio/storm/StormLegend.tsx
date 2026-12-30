import { MapLegendPanel } from '@/components/ui/map-panels'
import { ScaleRamp } from '../fields/ScaleRamp'
import type { StormLegend as Legend } from './legend'

/** The 3D view's scale, in the panel every map uses. Exports draw it into the picture (`annotations.ts`). */
export function StormLegend({ legend, creditSpace }: { legend: Legend; creditSpace: number }) {
  const { title, detail, simulated, scale, masked, wind } = legend
  return (
    <MapLegendPanel
      collapsible
      defaultCollapsed="mobile"
      className="ws-legend"
      title={<span className="whitespace-normal">{title}</span>}
      // The credits are drawn along the foot of the picture.
      style={{ bottom: creditSpace + 6 }}
    >
      {scale && <ScaleRamp legend={scale} masked={masked} />}
      <div className="mt-1 space-y-0.5 text-xs text-muted-foreground">
        <p>{detail}</p>
        {wind && (
          <p>
            {wind.title && <span className="font-medium text-foreground">{wind.title}</span>}
            {wind.title && <br />}
            {wind.provider} · {wind.time}
          </p>
        )}
        {simulated && <p className="text-[var(--ws-amber)]">Simulated {simulated}</p>}
      </div>
    </MapLegendPanel>
  )
}
