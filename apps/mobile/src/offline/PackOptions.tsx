import { FieldGroup, Switch, Text } from '@expo/ui'
import { useMemo, useState } from 'react'
import { planPack } from '@/lib/offlinePacks/coverage'
import { PACK_SOURCES, type ExtraSourceId, type PackRequest } from '@/lib/offlinePacks/model'
import { sizeLabel, type Selection } from './area'
import { packSelector } from './packRequest'

const OPTIONS: { source: ExtraSourceId; label: string; detail: string }[] = [
  { source: 'elevation', label: 'Elevation and hillshade', detail: 'Hillshade and elevation bands' },
  { source: 'slope', label: 'Slope angle', detail: 'Avalanche slope classes from 27°' },
  { source: 'aspect', label: 'Aspect', detail: 'The way each slope faces' },
  { source: 'avalanche', label: 'Avalanche forecast', detail: 'Avalanche Canada, dated' },
  { source: 'weather', label: 'Weather', detail: 'Open-Meteo forecast for the centre' },
]

/**
 * The "Terrain and conditions" choices of a basemap download, with their size and the first limit the
 * area breaks. Nothing is fetched to plan; the transfer enforces the budget against real bytes.
 */
export function usePackOptions(selection: Selection | undefined, enabled: boolean) {
  const [request, setRequest] = useState<PackRequest>({})
  // A closed form forgets its choices (state adjusted while rendering, not in an effect).
  const [open, setOpen] = useState(!!selection)
  if (open !== !!selection) {
    setOpen(!!selection)
    if (!selection) setRequest({})
  }
  const chosen = enabled && Object.values(request).some(Boolean)
  const plan = useMemo(() => {
    if (!chosen || !selection) return
    try {
      return planPack(packSelector(selection), request)
    } catch (e) {
      return { sources: [], estimateBytes: 0, problem: e instanceof Error ? e.message : 'Unable to plan this area.' }
    }
  }, [chosen, selection, request])
  if (!enabled || !selection) return { request: undefined, plan: undefined, content: null }
  const derived = request.slope || request.aspect
  const content = (
    <FieldGroup.Section title="Terrain and conditions">
      {OPTIONS.map(({ source, label }) => (
        <Switch
          key={source}
          testID={'pack-' + source}
          label={label}
          // Slope and aspect are drawn from the elevation tiles, so asking for either keeps them.
          value={!!request[source] || (source === 'elevation' && !!derived)}
          onValueChange={(on) => setRequest((r) => ({ ...r, [source]: on }))}
        />
      ))}
      <FieldGroup.SectionFooter>
        <Text>
          {plan
            ? (plan.problem ??
              'Terrain and conditions ' +
                sizeLabel(plan.estimateBytes) +
                ' · ' +
                plan.sources
                  .filter((s) => s.count)
                  .map((s) => s.count.toLocaleString() + ' ' + PACK_SOURCES[s.source].label.toLowerCase() + ' tiles')
                  .join(' · '))
            : 'Elevation, slope and aspect stay on the phone. Forecasts are kept with their dates and shown as expired once out of date.'}
        </Text>
        {request.avalanche ? (
          <Text>The avalanche forecast is a copy for this phone only. Check avalanche.ca before you go.</Text>
        ) : null}
      </FieldGroup.SectionFooter>
    </FieldGroup.Section>
  )
  return { request: chosen ? request : undefined, plan, content }
}
