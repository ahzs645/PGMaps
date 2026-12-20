import { FieldGroup, Switch, Text } from '@expo/ui'
import { useEffect, useMemo, useState } from 'react'
import { SITE } from '@/lib/mapApps/links'
import {
  avalancheOffer,
  loadAvalancheRegions,
  offersAvalanche,
  withAvalancheDefault,
  type AvalancheRegion,
} from '@/lib/offlinePacks/avalancheOffer'
import { planPack } from '@/lib/offlinePacks/coverage'
import { PACK_SOURCES, type ExtraSourceId, type PackRequest } from '@/lib/offlinePacks/model'
import { sizeLabel, type Selection } from './area'
import { packSelector } from './packRequest'

const OPTIONS: { source: ExtraSourceId; label: string; detail: string }[] = [
  { source: 'elevation', label: 'Elevation and hillshade', detail: 'Hillshade and elevation bands' },
  { source: 'slope', label: 'Slope angle', detail: 'Avalanche slope classes from 27°' },
  { source: 'aspect', label: 'Aspect', detail: 'The way each slope faces' },
  // Off by default: about 30 KB and 100–150 ms a tile on the phone, for hillshade without tile seams (docs/offline-packs.md).
  { source: 'hillshade', label: 'Hillshade without seams', detail: 'Drawn on this phone; larger and slower' },
  { source: 'avalanche', label: 'Avalanche forecast', detail: 'Avalanche Canada, dated' },
  { source: 'weather', label: 'Weather', detail: 'Open-Meteo forecast for the centre' },
]

const userAgent = 'PGMaps-Field/0.1 (' + SITE + ')'

async function getJson(url: string, signal: AbortSignal) {
  const response = await fetch(url, { signal, headers: { 'User-Agent': userAgent } })
  if (!response.ok) throw Error(String(response.status))
  return response.json()
}

/**
 * Avalanche Canada's regions with their forecasts' valid-until, read each time the options open: undefined
 * while reading, null when they could not be read (offline, an error, too slow), which hides the option.
 */
function useAvalancheRegions(active: boolean) {
  const [regions, setRegions] = useState<AvalancheRegion[] | null | undefined>()
  useEffect(() => {
    if (!active) return
    const controller = new AbortController()
    void loadAvalancheRegions(getJson, controller.signal).then((read) => {
      if (!controller.signal.aborted) setRegions(read)
    })
    return () => controller.abort()
  }, [active])
  return active ? regions : undefined
}

/**
 * The "Terrain and conditions" choices of a basemap download, with their size and the first limit the
 * area breaks. Nothing is fetched to plan; the transfer enforces the budget against real bytes.
 *
 * The avalanche forecast is offered only where the area overlaps a forecast region with a current forecast
 * (`avalancheOffer`), and is then on unless the person turns it off; elsewhere, or when the regions cannot be
 * read, it is hidden and left out.
 */
export function usePackOptions(selection: Selection | undefined, enabled: boolean) {
  const [request, setRequest] = useState<PackRequest>({})
  // A closed form forgets its choices (state adjusted while rendering, not in an effect).
  const [open, setOpen] = useState(!!selection)
  if (open !== !!selection) {
    setOpen(!!selection)
    if (!selection) setRequest({})
  }
  const regions = useAvalancheRegions(enabled && !!selection)
  const offer = useMemo(() => {
    if (!regions || !selection) return null
    try {
      return avalancheOffer(regions, packSelector(selection), new Date())
    } catch {
      return null
    }
  }, [regions, selection])
  const offered = offersAvalanche(offer)
  const settled = useMemo(() => withAvalancheDefault(request, offer), [request, offer])
  const chosen = enabled && Object.values(settled).some(Boolean)
  const plan = useMemo(() => {
    if (!chosen || !selection) return
    try {
      return planPack(packSelector(selection), settled)
    } catch (e) {
      return { sources: [], estimateBytes: 0, problem: e instanceof Error ? e.message : 'Unable to plan this area.' }
    }
  }, [chosen, selection, settled])
  if (!enabled || !selection) return { request: undefined, plan: undefined, content: null }
  const derived = settled.slope || settled.aspect || settled.hillshade
  const tiles = plan?.sources
    .filter((s) => s.count)
    .map((s) => s.count.toLocaleString() + ' ' + PACK_SOURCES[s.source].label.toLowerCase() + ' tiles')
  const footer = [
    plan
      ? (plan.problem ?? ['Terrain and conditions ' + sizeLabel(plan.estimateBytes), ...(tiles ?? [])].join(' · '))
      : 'Elevation, slope and aspect stay on the phone. Forecasts are kept with their dates and shown as expired once out of date.',
    settled.avalanche
      ? 'The avalanche forecast is a copy for this phone only. Check avalanche.ca before you go.'
      : undefined,
  ]
    .filter(Boolean)
    .join('\n\n')
  const content = (
    <FieldGroup.Section title="Terrain and conditions">
      {OPTIONS.filter(({ source }) => source !== 'avalanche' || offered).map(({ source, label }) => (
        <Switch
          key={source}
          testID={'pack-' + source}
          label={label}
          // Slope, aspect and baked hillshade are drawn from the elevation tiles, so asking for any keeps them.
          value={!!settled[source] || (source === 'elevation' && !!derived)}
          onValueChange={(on) => setRequest((r) => ({ ...r, [source]: on }))}
        />
      ))}
      <FieldGroup.SectionFooter>
        {/* One Text: a SwiftUI section footer showed only the first of two. */}
        <Text>{footer}</Text>
      </FieldGroup.SectionFooter>
    </FieldGroup.Section>
  )
  return { request: chosen ? settled : undefined, plan, content }
}
