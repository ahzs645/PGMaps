import { stemThemes, stemPairs } from './stems/themes'
import { LegendItem, MapLegendNote, MapLegendPanel, MapSteppedLegend } from '@/components/ui/map-panels'
import { SPECIES_NAMES } from './allometry'
import {
  INVENTORY_OTHER_SPECIES_COLOUR,
  INVENTORY_RAMP,
  INVENTORY_RAMP_SCALES,
  INVENTORY_REVIEW_COLOURS,
  INVENTORY_STRUCTURE_COLOURS,
  INVENTORY_SELECTION_COLOUR,
  INVENTORY_SPECIES_COLOURS,
  INVENTORY_UNAVAILABLE_COLOUR,
} from './summary'

export const INVENTORY_COLOUR_OPTIONS = [
  { value: 'height', label: 'Height' },
  { value: 'species', label: 'Species assumption' },
  { value: 'dbh', label: 'Estimated / entered DBH' },
  { value: 'volume', label: 'Modelled total volume' },
  { value: 'texture', label: 'Crown texture' },
  { value: 'structure', label: 'Point-cloud assessment' },
  { value: 'review', label: 'Review status' },
  ...Object.entries({ ...stemPairs, ...stemThemes }).map(([value, { title }]) => ({ value, label: title })),
] as const

const REVIEW_LABELS: Record<keyof typeof INVENTORY_REVIEW_COLOURS, string> = {
  accepted: 'Accepted',
  excluded: 'Excluded',
  split: 'Suspected split',
  merged: 'Suspected merged',
  unreviewed: 'Unreviewed',
}

/** The crown map's colours, read from the same constants `inventoryMapFeatures` paints with. */
export function InventoryLegend({ colour }: { colour: string }) {
  const title = INVENTORY_COLOUR_OPTIONS.find((option) => option.value === colour)?.label ?? 'Crowns'
  const scale = INVENTORY_RAMP_SCALES[colour]
  return (
    <MapLegendPanel
      title={title}
      description={scale ? `${scale.label}${scale.unit ? ` (${scale.unit})` : ''}` : undefined}
      collapsible
      defaultCollapsed="mobile"
      width="md"
      aria-label="Inventory map legend"
    >
      <div className="space-y-1.5 text-xs text-muted-foreground">
        {stemThemes[colour] ? (
          stemThemes[colour].legend.map(([label, fill]) => (
            <LegendItem key={label} color={fill} swatchShape="square" label={label} />
          ))
        ) : colour === 'species' ? (
          <>
            {Object.entries(INVENTORY_SPECIES_COLOURS).map(([code, fill]) => (
              <LegendItem key={code} color={fill} swatchShape="square" label={SPECIES_NAMES[code] ?? code} />
            ))}
            <LegendItem color={INVENTORY_OTHER_SPECIES_COLOUR} swatchShape="square" label="Other species" />
          </>
        ) : colour === 'structure' ? (
          <>
            {Object.entries(INVENTORY_STRUCTURE_COLOURS).map(([status, fill]) => (
              <LegendItem key={status} color={fill} swatchShape="square" label={status} />
            ))}
            <LegendItem color={INVENTORY_UNAVAILABLE_COLOUR} swatchShape="square" label="Unavailable" />
          </>
        ) : colour === 'review' ? (
          Object.entries(INVENTORY_REVIEW_COLOURS).map(([status, fill]) => (
            <LegendItem
              key={status}
              color={fill}
              swatchShape="square"
              label={REVIEW_LABELS[status as keyof typeof REVIEW_LABELS]}
            />
          ))
        ) : scale ? (
          <>
            <MapSteppedLegend
              aria-label={`${scale.label} classes`}
              bands={INVENTORY_RAMP.map((fill, index) => ({ color: fill, label: index * (scale.max / 5) }))}
              labels={[0, scale.max / 2, `${scale.max}+${scale.unit ? ` ${scale.unit}` : ''}`]}
            />
            <LegendItem color={INVENTORY_UNAVAILABLE_COLOUR} swatchShape="square" label="Unavailable" />
          </>
        ) : null}
        <LegendItem color={INVENTORY_SELECTION_COLOUR} swatchShape="line" label="Selection boundary" />
        <MapLegendNote>
          {colour === 'stemInspection'
            ? 'Review prompts only. Condition and safety are unknown.'
            : colour === 'stemSupport'
              ? 'A count alone cannot establish a stem.'
              : colour.startsWith('stem')
                ? 'Grey indicates insufficient evidence.'
                : 'Counts use canopy-apex membership, not fractional crowns.'}
        </MapLegendNote>
      </div>
    </MapLegendPanel>
  )
}
