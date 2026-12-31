import { locationResources, storyThemes } from '../adapters/researchMap'
import type { ExplorerFeature } from './featureTypes'
import { useEffect } from 'react'
import { useMap } from '@/components/ui/map'
import type { ResearchRecordsLocation } from '../adapters/researchRecordsTypes'
import { DEFAULT_LOCALE } from '@/lib/format'

export function LocationCameraFocus({ location }: { location: ResearchRecordsLocation | null }) {
  const { map, isLoaded } = useMap()
  const longitude = location?.coordinates?.lon
  const latitude = location?.coordinates?.lat
  const id = location?.id
  useEffect(() => {
    if (!map || !isLoaded || longitude === undefined || latitude === undefined) return
    map.easeTo({ center: [longitude, latitude], zoom: Math.max(map.getZoom(), 8), duration: 600 })
  }, [map, isLoaded, id, longitude, latitude])
  return null
}

export function LocationPopupFeature({
  feature,
  name,
  measurements,
  count,
  resourceTypes,
  resourceTypeColors,
  resourceTypeLabels,
  recordPlural,
  source,
}: {
  feature: ExplorerFeature<'location-popup'>
  name: string
  measurements?: NonNullable<ResearchRecordsLocation['measurement']>[]
  count: number
  resourceTypes: Record<string, number>
  resourceTypeColors: Record<string, string>
  resourceTypeLabels: Record<string, string>
  recordPlural: string
  source?: ResearchRecordsLocation['source']
}) {
  if (measurements?.length) {
    return (
      <div className="space-y-2">
        <h3 className="text-sm font-semibold">
          {name} · {measurements[0].group}
        </h3>
        {measurements.map(({ category, value, unit }, index) => (
          <div key={index} className="flex items-center gap-2 text-xs">
            <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: resourceTypeColors[category] }} />
            <span className="flex-1 text-muted-foreground">{resourceTypeLabels[category]}</span>
            <strong className="tabular-nums">
              {value === null ? 'Unreported' : `${value.toLocaleString(DEFAULT_LOCALE)} ${unit}`}
            </strong>
          </div>
        ))}
      </div>
    )
  }
  const sorted = locationResources(resourceTypes, feature.maxCategories)
  const maxTypeCount = sorted[0]?.[1] ?? 1
  const showComparisonBars = sorted.some(([, typeCount]) => typeCount !== maxTypeCount)

  if (source) {
    const region = sorted[0]?.[0]
    return (
      <div className="space-y-2">
        <h3 className="text-sm font-semibold">{name}</h3>
        <p className="text-xs text-muted-foreground">
          {region ? (resourceTypeLabels[region] ?? region) : null}
          {region && source.month ? ' · ' : null}
          {source.month ? <time dateTime={source.month}>{source.month}</time> : null}
        </p>
        {source.tags.length > 0 ? <p className="text-xs text-muted-foreground">{storyThemes(source.tags)}</p> : null}
        <a
          href={source.url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-block text-sm font-medium text-primary underline underline-offset-4"
        >
          Read the original story
        </a>
      </div>
    )
  }

  return (
    <div className="space-y-2">
      <div>
        <h3 className="text-sm font-semibold">{name}</h3>
        <p className="text-xs text-muted-foreground">
          {count.toLocaleString(DEFAULT_LOCALE)} {recordPlural} (filtered)
        </p>
      </div>
      <div className="space-y-1">
        {sorted.map(([type, typeCount]) => (
          <div key={type} className="flex items-center gap-2 text-xs">
            <span
              className={showComparisonBars ? 'size-2 shrink-0 rounded-full' : 'size-2.5 shrink-0 rounded-sm'}
              style={{ backgroundColor: resourceTypeColors[type] ?? resourceTypeColors.other }}
            />
            {showComparisonBars ? (
              <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                <span
                  className="block h-full rounded-full"
                  style={{
                    width: `${(typeCount / maxTypeCount) * 100}%`,
                    backgroundColor: resourceTypeColors[type] ?? resourceTypeColors.other,
                  }}
                />
              </span>
            ) : null}
            <span
              className={
                showComparisonBars
                  ? 'w-16 truncate text-right text-muted-foreground'
                  : 'min-w-0 flex-1 text-muted-foreground'
              }
            >
              {resourceTypeLabels[type] ?? type}
            </span>
            <span className="w-6 text-right font-medium">{typeCount}</span>
          </div>
        ))}
      </div>
    </div>
  )
}
