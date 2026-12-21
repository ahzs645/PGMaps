import { Column, FieldGroup, ListItem, Picker, Row, Text } from '@expo/ui'
import { useCallback, useMemo, useState } from 'react'
import { Alert } from 'react-native'
import { DINING_CATEGORIES, ROULETTE_CATEGORIES, type RouletteCategory } from '@/maps/foodmap/dining'
import { HAZARD_RATINGS } from '@/lib/mapApps/foodBands'
import { HAZARD_HEX_COLORS } from '@/maps/foodmap/hazard'
import { MapActionRow } from '../../../components/native/MapActionRow'
import { SizeStepper } from '../../../components/native/SizeStepper'
import { useTheme } from '../../../components/theme'
import type { HazardRating } from '@/maps/foodmap/types'
import { sampleWheel, wheelChoices, wheelSound, wheelSoundOptions, type WheelSound } from '@/lib/mapApps/wheel'
import { BareRow } from '../../../components/native/BareRow'
import { SegmentedPicker } from '../../../components/native/SegmentedPicker'
import { RowIcon, ROW_ICONS } from '../../../components/native/RowIcon'
import { Supporting } from '../../../components/native/Supporting'
import { Wheel } from '../../../widgets/Wheel'
import { haptic } from '../../../components/haptics'
import { foodChoices } from './foodChoices'
import type { ToolProps } from '../../../tools/registry'

function FoodDetail({ description, rating }: { description: string; rating: HazardRating }) {
  const { dark } = useTheme()
  const color = HAZARD_HEX_COLORS[dark ? 'dark' : 'light'][rating]
  return (
    <Column spacing={5}>
      <Supporting>{description}</Supporting>
      <Row
        alignment="center"
        spacing={5}
        style={{
          backgroundColor: color + (dark ? '42' : '24'),
          borderRadius: 14,
          paddingHorizontal: 9,
          paddingVertical: 4,
        }}
      >
        <Row style={{ backgroundColor: color, width: 8, height: 8, borderRadius: 4 }} />
        <Text textStyle={{ fontSize: 13, fontWeight: '600' }}>
          {rating === 'Unknown' ? 'Hazard unknown' : rating + ' hazard'}
        </Text>
      </Row>
    </Column>
  )
}

const sections = [
  { value: 'wheel', label: 'Wheel' },
  { value: 'places', label: 'Places' },
  { value: 'options', label: 'Options' },
] as const
const toggle = <T,>(values: T[], value: T) =>
  values.includes(value) ? values.filter((v) => v !== value) : [...values, value]

export function FoodSpinner(props: ToolProps) {
  const [categories, setCategories] = useState<RouletteCategory[]>([...DINING_CATEGORIES])
  const [excluded, setExcluded] = useState<HazardRating[]>([])
  const [radius, setRadius] = useState(0)
  const [source, setSource] = useState('center')
  const [location] = useState(props.position)
  const [center] = useState(props.center)
  const [months, setMonths] = useState(12)
  const [limit, setLimit] = useState(-1)
  const [size, setSize] = useState(8)
  const [shuffle, reshuffle] = useState(0)
  const [spinning, setSpinning] = useState(false)
  const [winner, setWinner] = useState<number>()
  const [section, setSection] = useState<(typeof sections)[number]['value']>('wheel')
  const [sound, setSound] = useState(() => wheelSound(props.wheelSound).value)
  function chooseSound(value: WheelSound) {
    setSound(value)
    void props.saveWheelSound(value).catch(() => {
      Alert.alert('Could not save sound preference', 'Your choice still applies to this wheel.')
    })
  }
  const origin = source === 'gps' ? location : center
  const eligible = useMemo(
    () =>
      foodChoices(props.results, { categories, excluded, radius, origin: radius ? origin : undefined, limit, months }),
    [props.results, categories, excluded, radius, origin, limit, months],
  )
  const draw = useMemo(() => sampleWheel(eligible, size), [eligible, size, shuffle])
  const entries = useMemo(() => wheelChoices(draw.map((r) => r.place.title)), [draw])
  const chosen = winner === undefined ? undefined : draw[winner]
  const count = draw.length + ' on wheel · ' + eligible.length + ' eligible'
  const stop = useCallback(() => setSpinning(false), [])
  function change(apply: () => void) {
    if (spinning) return
    setWinner(undefined)
    apply()
  }
  function reset() {
    setCategories([...DINING_CATEGORIES])
    setExcluded([])
    setRadius(0)
    setSource('center')
    setLimit(-1)
    setMonths(12)
    setSize(8)
  }
  const shuffleAction = (
    <ListItem leading={<RowIcon name={ROW_ICONS.restart} />} onPress={() => change(() => reshuffle((n) => n + 1))}>
      Shuffle places
    </ListItem>
  )
  return (
    <>
      <Wheel
        visible={section === 'wheel'}
        sound={sound}
        again={!!chosen}
        entries={entries}
        spinning={spinning}
        onReset={stop}
        onStart={() => {
          setWinner(undefined)
          setSpinning(true)
        }}
        onFinish={(id) => {
          const index = entries.findIndex((e) => e.id === id)
          stop()
          if (index >= 0) {
            setWinner(index)
            haptic.done()
          }
        }}
      >
        <SegmentedPicker<(typeof sections)[number]['value']>
          label="Food spinner view"
          options={sections}
          value={section}
          disabled={spinning}
          onChange={setSection}
        />
      </Wheel>
      {section === 'places' && draw.length ? (
        <FieldGroup.Section title={count}>
          {shuffleAction}
          {draw.map(({ place, category, rating }, index) => (
            <ListItem
              key={entries[index].id}
              onPress={() => props.inspect(place)}
              supportingText={
                <FoodDetail description={[place.detail[0], category].filter(Boolean).join(' · ')} rating={rating} />
              }
              trailing={winner === index ? <RowIcon name={ROW_ICONS.selected} /> : undefined}
            >
              {entries[index].name}
            </ListItem>
          ))}
        </FieldGroup.Section>
      ) : null}
      {section === 'wheel' && chosen ? (
        <FieldGroup.Section title="Your pick">
          <MapActionRow onLocate={() => props.locate(chosen.place)}>
            <ListItem
              testID="wheel-winner"
              onPress={() => props.inspect(chosen.place)}
              supportingText={
                <FoodDetail
                  rating={chosen.rating}
                  description={[
                    chosen.place.detail[0],
                    chosen.category,
                    chosen.distance !== undefined ? chosen.distance.toFixed(1) + ' km' : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                />
              }
            >
              {chosen.place.title}
            </ListItem>
          </MapActionRow>
        </FieldGroup.Section>
      ) : null}
      {section !== 'options' && !spinning && (!draw.length || section === 'wheel') ? (
        <FieldGroup.Section>
          {!draw.length ? (
            <ListItem onPress={() => setSection('options')}>No matches. Change options</ListItem>
          ) : (
            shuffleAction
          )}
          <FieldGroup.SectionFooter>
            <Text>
              {(props.downloaded
                ? 'Offline · downloaded ' + new Date(props.downloaded).toLocaleDateString() + '. '
                : '') + 'Uses your filtered map results. Tap a pick for inspection history.'}
            </Text>
          </FieldGroup.SectionFooter>
        </FieldGroup.Section>
      ) : null}
      {section === 'options' ? (
        <>
          <FieldGroup.Section title="Wheel sounds">
            <BareRow>
              <SegmentedPicker<WheelSound>
                label="Wheel sounds"
                options={wheelSoundOptions}
                value={sound}
                onChange={chooseSound}
              />
            </BareRow>
          </FieldGroup.Section>
          <FieldGroup.Section title="Wheel size">
            {eligible.length > 2 ? (
              <SizeStepper
                label={size ? draw.length + ' places' : 'All ' + draw.length + ' places'}
                value={draw.length}
                min={2}
                max={eligible.length}
                onChange={(n) => change(() => setSize(n === eligible.length ? 0 : n))}
              />
            ) : (
              <Text>{draw.length === 1 ? '1 place' : draw.length + ' places'}</Text>
            )}
            {eligible.length > 2 ? (
              <ListItem
                onPress={() => change(() => setSize(size ? 0 : Math.min(8, eligible.length)))}
                trailing={!size ? <RowIcon name={ROW_ICONS.selected} /> : undefined}
              >
                Use all eligible places
              </ListItem>
            ) : null}
            <ListItem onPress={() => change(reset)}>Reset filters</ListItem>
            <FieldGroup.SectionFooter>
              <Text>{count}</Text>
            </FieldGroup.SectionFooter>
          </FieldGroup.Section>
          <FieldGroup.Section title="Distance">
            <Picker selectedValue={radius} onValueChange={(v) => change(() => setRadius(v))}>
              {[0, 1, 2, 5, 10, 20].map((n) => (
                <Picker.Item key={n} label={n ? n + ' km' : 'Any distance'} value={n} />
              ))}
            </Picker>
            {radius > 0 && location ? (
              <Picker selectedValue={source} onValueChange={(v) => change(() => setSource(v))}>
                <Picker.Item label="Map centre" value="center" />
                <Picker.Item label="My location" value="gps" />
              </Picker>
            ) : null}
            <FieldGroup.SectionFooter>
              <Text>Measured from the map centre or your position when you opened the wheel.</Text>
            </FieldGroup.SectionFooter>
          </FieldGroup.Section>
          <FieldGroup.Section title="Include categories">
            {ROULETTE_CATEGORIES.map((c) => (
              <ListItem
                key={c}
                onPress={() => change(() => setCategories(toggle(categories, c)))}
                trailing={categories.includes(c) ? <RowIcon name={ROW_ICONS.selected} /> : undefined}
              >
                {c}
              </ListItem>
            ))}
          </FieldGroup.Section>
          <FieldGroup.Section title="Include hazard ratings">
            {HAZARD_RATINGS.map((r) => (
              <ListItem
                key={r}
                onPress={() => change(() => setExcluded(toggle(excluded, r)))}
                trailing={excluded.includes(r) ? undefined : <RowIcon name={ROW_ICONS.selected} />}
              >
                {r}
              </ListItem>
            ))}
          </FieldGroup.Section>
          <FieldGroup.Section title="Reported violations">
            <Picker selectedValue={limit} onValueChange={(v) => change(() => setLimit(v))}>
              {[-1, 0, 1, 2, 3, 5, 10].map((n) => (
                <Picker.Item key={n} label={n < 0 ? 'Any number' : 'At most ' + n} value={n} />
              ))}
            </Picker>
            {limit >= 0 ? (
              <Picker selectedValue={months} onValueChange={(v) => change(() => setMonths(v))}>
                {[3, 6, 12, 24, 0].map((n) => (
                  <Picker.Item key={n} label={n ? n + ' months' : 'All time'} value={n} />
                ))}
              </Picker>
            ) : null}
            <FieldGroup.SectionFooter>
              <Text>Based on recorded inspections. Missing reports can affect the count.</Text>
            </FieldGroup.SectionFooter>
          </FieldGroup.Section>
        </>
      ) : null}
    </>
  )
}
