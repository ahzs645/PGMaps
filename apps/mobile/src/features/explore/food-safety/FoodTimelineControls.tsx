import { FieldGroup, ListItem, Picker, Text } from '@expo/ui'
import { WINDOW_OPTIONS } from '@/maps/foodmap/inspectionTimeline'
import { SegmentedPicker } from '../../../components/native/SegmentedPicker'
import { CategoryFilter } from '../../../maps/CategoryFilter'
import type { Workspace } from '../../../maps/useMapWorkspace'
import { latestFood, type ChangeDirection } from './foodTimeline'

export function FoodTimelineControls({ w }: { w: Workspace }) {
  const timeline = w.extras.food
  if (!timeline)
    return (
      <FieldGroup.Section title="Inspection history">
        <Text>No dated inspection records in this view.</Text>
      </FieldGroup.Section>
    )
  const { buckets, better, worse, date, selection, set } = timeline
  const hazard = w.colourChoice?.kind === 'hazard'
  const show = (mode: string) => w.setMapChoice(mode === 'hazard' ? { kind: 'hazard' } : undefined)
  return (
    <>
      <FieldGroup.Section title="Inspection timeline">
        <SegmentedPicker
          label="Food map colours"
          options={[
            { value: 'violations', label: 'Violations' },
            { value: 'hazard', label: 'Hazard rating' },
          ]}
          value={hazard ? 'hazard' : 'violations'}
          onChange={show}
        />
        <Picker
          selectedValue={date}
          accessibilityLabel="Inspection month"
          testID="food-month"
          onValueChange={(month: string) => {
            set((old) => ({ ...old, date: month }))
            if (w.colourChoice?.kind === 'food') show('violations')
          }}
        >
          {buckets
            .slice()
            .reverse()
            .map(({ label, value, critical, changes }) => (
              <Picker.Item
                key={value}
                value={value}
                label={label + ' · ' + (hazard ? changes + ' rating changes' : critical + ' critical violations')}
              />
            ))}
        </Picker>
        {!hazard ? (
          <Picker
            selectedValue={selection.months || -1}
            accessibilityLabel="Violation window"
            testID="food-window"
            onValueChange={(size: number) => {
              set((old) => ({ ...old, months: size < 0 ? 0 : size }))
              show('violations')
            }}
          >
            {WINDOW_OPTIONS.map(({ value, label }) => (
              <Picker.Item key={value} label={'Window · ' + label} value={value} />
            ))}
          </Picker>
        ) : null}
        <FieldGroup.SectionFooter>
          <Text>
            {hazard
              ? 'Ratings reflect the last recorded inspection through the selected month. Unknown means no earlier rating is available.'
              : 'Counts use inspections through the selected month.' +
                (timeline.rateShift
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
      <FieldGroup.Section title="Rating changes this month">
        <Picker
          selectedValue={selection.direction}
          accessibilityLabel="Filter by rating change"
          testID="food-changes"
          onValueChange={(direction: ChangeDirection) => {
            set((old) => ({ ...old, direction }))
            if (direction !== 'all') show('hazard')
          }}
        >
          <Picker.Item label="All facilities" value="all" />
          <Picker.Item label="Any change" value="changed" />
          <Picker.Item label="Improved" value="better" />
          <Picker.Item label="Worsened" value="worse" />
        </Picker>
        <Text>{better.toLocaleString() + ' improvements · ' + worse.toLocaleString() + ' increases in risk'}</Text>
        {timeline.earlier || selection.months !== latestFood.months || selection.direction !== 'all' ? (
          <ListItem onPress={() => set(latestFood)}>Reset timeline</ListItem>
        ) : null}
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
