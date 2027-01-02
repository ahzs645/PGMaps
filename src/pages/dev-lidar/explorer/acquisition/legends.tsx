import { ScaleBar } from '../DisplayControls'
import { num } from '../viewState'
import { STATES, type State } from './acquisition'
import { CLASS_LEGEND, FRACTION_SCALE, STATION_COLOUR, type OcclusionOptions, type ScannerItems } from './scene'

/** Said in the legend too, because the row can be folded while the layer is drawn. */
function Caution({ synthetic, adrift }: { synthetic: boolean; adrift: boolean }) {
  if (!synthetic && !adrift) return null
  return <span className="block text-warning">{synthetic ? 'Synthetic example' : 'Not at its real position'}</span>
}

export function ScannerLegend({
  items,
  synthetic,
  adrift,
}: {
  items: ScannerItems
  synthetic: boolean
  adrift: boolean
}) {
  const { domain, timeline, samples, stations } = items
  return (
    <div className="space-y-1">
      <span className="block font-medium">Scanner path</span>
      {domain && timeline && samples.length > 0 && (
        <ScaleBar domain={domain} gradient={timeline.gradient} format={(v) => num(v, 3) + ' s'} />
      )}
      {stations.length > 0 && (
        <span className="flex items-center gap-1.5">
          <span aria-hidden className="size-2 rounded-full" style={{ background: STATION_COLOUR }} />
          Fixed stations
        </span>
      )}
      <Caution synthetic={synthetic} adrift={adrift} />
    </div>
  )
}

export function OcclusionLegend({
  options,
  totals,
  synthetic,
  adrift,
}: {
  options: OcclusionOptions
  totals: Record<State, number>
  synthetic: boolean
  adrift: boolean
}) {
  return (
    <div className="space-y-1">
      <span className="block font-medium">{options.colour === 'state' ? 'Occlusion voxels' : 'Blocked fraction'}</span>
      {options.colour === 'state' ? (
        <span className="flex flex-wrap gap-x-2.5 gap-y-0.5">
          {STATES.filter((state) => totals[state] && !options.hidden.includes(state)).map((state) => (
            <span key={state} className="inline-flex items-center gap-1">
              <span aria-hidden className="size-2 rounded-sm" style={{ background: CLASS_LEGEND[state].colour }} />
              {CLASS_LEGEND[state].label}
            </span>
          ))}
        </span>
      ) : (
        <>
          <ScaleBar domain={[0, 1]} gradient={FRACTION_SCALE.gradient} format={(v) => num(v * 100) + '%'} />
          <span className="block text-muted-foreground">Grey · not reported</span>
        </>
      )}
      <Caution synthetic={synthetic} adrift={adrift} />
    </div>
  )
}
