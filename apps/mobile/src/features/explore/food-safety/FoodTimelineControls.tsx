import { FieldGroup, ListItem, Picker, Text } from '@expo/ui'
import { MAP_TIMELINES } from '@/lib/mapApps/mapTimelines'
import { SegmentedPicker } from '../../../components/native/SegmentedPicker'
import { CategoryFilter } from '../../../maps/CategoryFilter'
import type { Workspace } from '../../../maps/useMapWorkspace'
import type { ChangeDirection } from './foodTimeline'

export function FoodTimelineControls({ w }: { w: Workspace }) {
  const food = w.extras.food
  if (!food)
    return (
      <FieldGroup.Section title="Inspection history">
        <Text>No dated inspection records in this view.</Text>
      </FieldGroup.Section>
    )
  const { better, worse, control } = food
  const hazard = w.colourChoice?.kind === 'hazard'
  const show = (mode: string) => w.setMapChoice(mode === 'hazard' ? { kind: 'hazard' } : undefined)
  return (
    <>
      <FieldGroup.Section title="Inspections">
        <SegmentedPicker
          label="Food map colours"
          options={[
            { value: 'violations', label: 'Violations' },
            { value: 'hazard', label: 'Hazard rating' },
          ]}
          value={hazard ? 'hazard' : 'violations'}
          onChange={show}
        />
        {!hazard ? (
          <Picker
            selectedValue={control.window}
            accessibilityLabel="Violation window"
            testID="food-window"
            onValueChange={(size: number) => {
              control.setWindow(size)
              show('violations')
            }}
          >
            {MAP_TIMELINES.food.windows.map(({ value, label }) => (
              <Picker.Item key={value} label={'Window · ' + label} value={value} />
            ))}
          </Picker>
        ) : null}
        <FieldGroup.SectionFooter>
          <Text>
            {hazard
              ? 'Ratings reflect the last recorded inspection through ' +
                food.month +
                '. Unknown means no earlier rating is available.'
              : 'Counts use inspections in the window ending ' +
                food.month +
                '.' +
                (food.rateShift
                  ? ' Recorded violation rates changed in September 2022. Compare earlier months with care.'
                  : '')}
          </Text>
        </FieldGroup.SectionFooter>
      </FieldGroup.Section>
      {w.extras.categories ? (
        <CategoryFilter
          id="food"
          title="Hazard rating"
          state={w.extras.categories}
          footer={w.results.length.toLocaleString() + ' facilities match.'}
        />
      ) : null}
      <FieldGroup.Section title={'Rating changes in ' + food.month}>
        <Picker
          selectedValue={food.direction}
          accessibilityLabel="Filter by rating change"
          testID="food-changes"
          onValueChange={(direction: ChangeDirection) => {
            food.setDirection(direction)
            if (direction !== 'all') show('hazard')
          }}
        >
          <Picker.Item label="All facilities" value="all" />
          <Picker.Item label="Any change" value="changed" />
          <Picker.Item label="Improved" value="better" />
          <Picker.Item label="Worsened" value="worse" />
        </Picker>
        <Text>{better.toLocaleString() + ' improvements · ' + worse.toLocaleString() + ' increases in risk'}</Text>
        {food.changed ? <ListItem onPress={food.reset}>Reset dates and changes</ListItem> : null}
        <FieldGroup.SectionFooter>
          <Text>
            Counts compare consecutive rated inspections across this dataset. A facility may change more than once.
            Downloads retain full reports.
          </Text>
        </FieldGroup.SectionFooter>
      </FieldGroup.Section>
    </>
  )
}
