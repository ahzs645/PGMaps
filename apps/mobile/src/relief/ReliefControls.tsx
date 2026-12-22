import { ListItem, Picker, Slider, Switch, Text } from '@expo/ui'
import {
  DEFAULT_RELIEF_SETTINGS,
  RELIEF_PRESETS,
  reliefViewInfo,
  type ReliefView,
} from '@pgmaps/geo-toolkit/terrain/relief'
import {
  applyPreset,
  changeLook,
  changeSettings,
  flipLight,
  presetInUse,
  resetView,
  type ReliefLensState,
} from '@/features/relief-lens/reliefLensState'
import { RowContent } from '../components/native/RowContent'
import { Supporting } from '../components/native/Supporting'
import { Swatch } from '../maps/Legend'
import {
  fitRelief,
  isSized,
  metresText,
  reliefChoice,
  reliefChoices,
  reliefPresets,
  reliefSizes,
  waterRange,
  withSize,
} from './choices'
import type { ReliefEntry } from './picture'

const DIRECTIONS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west']
const HEIGHTS = [10, 20, 35, 45, 60]
const TIMES = [1, 2, 3, 5]
const CONTRASTS = [
  { value: 0.6, label: 'Soft' },
  { value: 1, label: 'Normal' },
  { value: 1.2, label: 'Firm' },
  { value: 1.8, label: 'Strong' },
]
const OWN = 'own'

/** Rows for a form section: the view, its light, the size it compares over, contrast and a water
 * level. Only what the view reads and the ground can carry is shown. */
export function ReliefControls({
  cell,
  lowest,
  highest,
  state,
  change,
  legend = [],
  without = [],
}: {
  /** Metres a cell of the ground covers. */
  cell: number
  lowest: number
  highest: number
  state: ReliefLensState
  change(next: ReliefLensState): void
  /** Shown here where the map has no room for a key of its own. */
  legend?: readonly ReliefEntry[]
  /** Views another choice beside this one already draws. */
  without?: readonly ReliefView[]
}) {
  const { settings, waterLevel } = state
  const { view } = settings
  const reads = reliefViewInfo(view).settings
  const choice = reliefChoice(view, cell)
  const presets = reliefPresets(cell).filter((p) => !without.includes(p.settings.view))
  const preset = presetInUse(state)
  const water = waterRange(lowest, highest)
  const contrast = state.looks[view]?.contrast ?? 1
  const set = (next: ReliefLensState) => change(fitRelief(next, cell))
  return (
    <>
      <RowContent>
        <Picker
          testID="relief-view"
          accessibilityLabel="Relief view"
          selectedValue={view}
          onValueChange={(next: ReliefView) => set(changeSettings(state, { view: next }))}
        >
          {reliefChoices(cell)
            .filter((c) => !without.includes(c.view))
            .map((c) => (
              <Picker.Item key={c.view} value={c.view} label={c.label} />
            ))}
        </Picker>
        <Text>{choice?.summary ?? ''}</Text>
      </RowContent>
      {legend.map(({ label, color }) => (
        <ListItem key={label} leading={<Swatch color={color} />}>
          {label}
        </ListItem>
      ))}
      <RowContent>
        <Picker
          testID="relief-preset"
          accessibilityLabel="Starting point"
          selectedValue={presets.some((p) => p.id === preset?.id) ? preset!.id : OWN}
          onValueChange={(id: string) => {
            const next = RELIEF_PRESETS.find((p) => p.id === id)
            if (next) set(applyPreset(state, next))
          }}
        >
          <Picker.Item value={OWN} label="Starting point · Your settings" />
          {presets.map((p) => (
            <Picker.Item key={p.id} value={p.id} label={'Starting point · ' + p.label} />
          ))}
        </Picker>
        {isSized(view) && (
          <Picker
            testID="relief-size"
            accessibilityLabel="Compared with the ground within"
            selectedValue={settings.radius}
            onValueChange={(metres: number) => set(changeSettings(state, withSize(metres)))}
          >
            {reliefSizes(cell).map((m) => (
              <Picker.Item key={m} value={m} label={'Compared over · ' + metresText(m)} />
            ))}
          </Picker>
        )}
        {reads.includes('sunAzimuth') && (
          <Picker
            testID="relief-light"
            accessibilityLabel="Light from"
            selectedValue={Math.round(settings.sunAzimuth / 45) % 8}
            onValueChange={(i: number) => set(changeSettings(state, { sunAzimuth: i * 45 }))}
          >
            {DIRECTIONS.map((direction, i) => (
              <Picker.Item key={direction} value={i} label={'Light from · ' + direction} />
            ))}
          </Picker>
        )}
        {reads.includes('sunAltitude') && (
          <Picker
            accessibilityLabel="Light height"
            selectedValue={settings.sunAltitude}
            onValueChange={(sunAltitude: number) => set(changeSettings(state, { sunAltitude }))}
          >
            {HEIGHTS.map((n) => (
              <Picker.Item key={n} value={n} label={'Light height · ' + n + '°'} />
            ))}
          </Picker>
        )}
        {reads.includes('exaggeration') && (
          <Picker
            accessibilityLabel="Heights exaggerated"
            selectedValue={settings.exaggeration}
            onValueChange={(exaggeration: number) => set(changeSettings(state, { exaggeration }))}
          >
            {TIMES.map((n) => (
              <Picker.Item
                key={n}
                value={n}
                label={n === 1 ? 'True heights' : 'Heights exaggerated · ' + n + ' times'}
              />
            ))}
          </Picker>
        )}
        <Picker
          accessibilityLabel="Contrast"
          selectedValue={contrast}
          onValueChange={(value: number) => set(changeLook(state, { contrast: value }))}
        >
          {CONTRASTS.map(({ value, label }) => (
            <Picker.Item key={value} value={value} label={'Contrast · ' + label} />
          ))}
        </Picker>
        <Switch
          testID="relief-water"
          label="Water level"
          value={waterLevel !== null}
          onValueChange={(on) => change({ ...state, waterLevel: on ? water.start : null })}
        />
        {waterLevel !== null && (
          <>
            <Text>{waterLevel.toFixed(water.step < 1 ? 1 : 0) + ' m above sea level'}</Text>
            <Slider
              testID="relief-water-level"
              min={water.min}
              max={water.max}
              step={water.step}
              value={Math.min(water.max, Math.max(water.min, waterLevel))}
              onValueChange={(value) => change({ ...state, waterLevel: value })}
            />
          </>
        )}
      </RowContent>
      {reads.includes('sunAzimuth') && (
        <ListItem
          testID="relief-flip"
          onPress={() => set(flipLight(state))}
          supportingText={<Supporting>A bank that turns into a ditch was a trick of the light</Supporting>}
        >
          Light from the other side
        </ListItem>
      )}
      <ListItem
        testID="relief-reset"
        onPress={() => set({ ...resetView(state), settings: { ...DEFAULT_RELIEF_SETTINGS, view }, waterLevel: null })}
      >
        Reset this view
      </ListItem>
    </>
  )
}
