import { FieldGroup, ListItem, Picker, Text } from '@expo/ui'
import { WATER_HAZARD_DOT_COLORS } from '@/lib/mapApps/waterLegend'
import { RowIcon, ROW_ICONS } from '../components/native/RowIcon'
import { DensityToggle } from './DensityToggle'
import { Swatch } from './Legend'
import type { useWater, WaterView } from './useWater'

const checked = (shown: boolean) => (shown ? <RowIcon name={ROW_ICONS.selected} /> : undefined)

export function WaterControls({ state: w }: { state: NonNullable<ReturnType<typeof useWater>> }) {
  return (
    <>
      <FieldGroup.Section title="Drinking water">
        <Picker
          testID="water-view"
          accessibilityLabel="Water view"
          selectedValue={w.view}
          onValueChange={(value: WaterView) => w.choose(value)}
        >
          <Picker.Item value="facilities" label="Facilities" />
          <Picker.Item value="notices" label="Notices" />
        </Picker>
        {w.loading ? <Text>Loading notices… Showing facilities.</Text> : null}
        {w.view === 'notices' && w.failed ? <ListItem onPress={w.retry}>Notices unavailable · Retry</ListItem> : null}
        <DensityToggle id="water-density" label="Density heatmap" enabled={w.heat} toggle={w.toggleHeat} />
        <FieldGroup.SectionFooter>
          <Text>Tap a facility for its samples and dated notices.</Text>
        </FieldGroup.SectionFooter>
      </FieldGroup.Section>
      {w.shown === 'notices' ? (
        <FieldGroup.Section title="Notice type">
          {w.kinds.map(({ kind, label, color, count }) => (
            <ListItem
              key={kind}
              testID={'water-kind-' + kind}
              leading={<Swatch color={color} symbol="point" />}
              trailing={checked(!w.hiddenKinds.includes(kind))}
              onPress={() => w.toggleKind(kind)}
            >
              {label + ' · ' + count.toLocaleString()}
            </ListItem>
          ))}
        </FieldGroup.Section>
      ) : (
        <>
          <FieldGroup.Section title="Hazard rating">
            {w.ratings.map(([rating, count]) => (
              <ListItem
                key={rating}
                testID={'water-rating-' + rating}
                leading={
                  <Swatch color={WATER_HAZARD_DOT_COLORS[rating] ?? WATER_HAZARD_DOT_COLORS.Unknown} symbol="point" />
                }
                trailing={checked(!w.hiddenRatings.includes(rating))}
                onPress={() => w.toggleRating(rating)}
              >
                {rating + ' · ' + count.toLocaleString()}
              </ListItem>
            ))}
          </FieldGroup.Section>
          <FieldGroup.Section title="Connection size">
            {w.types.map(([type, count]) => (
              <ListItem
                key={type}
                testID={'water-type-' + type}
                trailing={checked(!w.hiddenTypes.includes(type))}
                onPress={() => w.toggleType(type)}
              >
                {type + ' · ' + count.toLocaleString()}
              </ListItem>
            ))}
          </FieldGroup.Section>
        </>
      )}
    </>
  )
}
