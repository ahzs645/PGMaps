import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { ExternalLink } from '@/components/ui/text-button'
import { horizonOptions, mapForecastCredits, type ForecastHorizon, type ForecastModel } from './forecast'
import { dateLabel } from './time'

interface ForecastRangeProps {
  model: ForecastModel
  current: ForecastHorizon
  onLoad: (horizon: ForecastHorizon) => void
  loading: boolean
  end?: number
}

/** Changes remain local until Load. The range always applies to the grid
 * already on screen, even if the user has panned to inspect its edges. */
export function ForecastRange({ model, current, onLoad, loading, end }: ForecastRangeProps) {
  const [choice, setChoice] = useState(current)
  const options = horizonOptions(model)
  const changed = choice !== current
  return (
    <div className="space-y-1.5 text-[11px] leading-4 text-muted-foreground">
      {options.length > 1 && (
        <>
          <div className="ws-subheading">Forecast range</div>
          <SegmentedControl
            label="Forecast range"
            size="sm"
            value={choice}
            options={options.map((option) => ({ ...option, disabled: loading }))}
            onChange={setChoice}
          />
          {changed && (
            <>
              <p>
                Same area · up to about {mapForecastCredits(model, choice)}{' '}
                <ExternalLink href="https://open-meteo.com/en/pricing">API call units</ExternalLink>. Model coverage can
                end earlier.
              </p>
              <Button
                className="w-full"
                size="sm"
                variant="secondary"
                disabled={loading}
                onClick={() => onLoad(choice)}
              >
                Load forecast range
              </Button>
            </>
          )}
        </>
      )}
      {end != null && <p data-testid="forecast-range-end">Grid ends {dateLabel(end, 'utc')}.</p>}
      {current !== '48h' && (
        <p>
          Open-Meteo interpolates some hours. Coverage varies by field. Changing area or reopening a saved view resets
          to 48 hours.
        </p>
      )}
    </div>
  )
}
