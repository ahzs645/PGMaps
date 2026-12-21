import { useState } from 'react'
import { FieldGroup, ListItem, Switch, Text } from '@expo/ui'
import { RowIcon, ROW_ICONS } from '../components/native/RowIcon'
import { Sheet } from '../components/native/Sheet'
import { Supporting } from '../components/native/Supporting'
import { useTheme } from '../components/theme'
import { RideWeather, type WeatherSettings } from './RideSettings'
import { HillCredits } from './HillCredits'
import type { SkiId } from './catalogue'
import type { RideControlState, RidePause, SendCommand } from './rideControls'
import type { RideDisplay } from './rideEngine'

type Props = WeatherSettings & {
  id: SkiId
  state: RideControlState
  paused: RidePause | null
  display?: RideDisplay
  options: boolean
  send: SendCommand
  closeOptions(): void
  leave(): void
  startRun(id: string): void
}

/** The game owns the pause, including a pause triggered by losing focus. */
export function RideMenu({
  conditions,
  changeConditions,
  id,
  state,
  paused,
  display,
  options,
  send,
  closeOptions,
  leave,
  startRun,
}: Props) {
  const [panel, show] = useState<'controls' | 'times'>()
  const theme = useTheme()
  function resume() {
    closeOptions()
    if (paused) send('resume')
  }
  return (
    <Sheet
      title={paused ? 'Ride paused' : 'Ride options'}
      visible={!!paused || options}
      onClose={resume}
      onDismiss={() => show(undefined)}
      containerColor={theme.card}
      compactHeader={!!paused}
    >
      {paused && (
        <FieldGroup.Section>
          <ListItem
            testID="ride-resume"
            supportingText={<Supporting>{`Altitude ${paused.altitude} m · Drop ${paused.drop} m`}</Supporting>}
            leading={<RowIcon name={{ ios: 'play.fill', android: 'play_arrow' }} />}
            onPress={resume}
          >
            Resume ride
          </ListItem>
          <ListItem leading={<RowIcon name={ROW_ICONS.restart} />} onPress={() => send('respawn')}>
            Return to start
          </ListItem>
          <ListItem leading={<RowIcon name={{ ios: 'map', android: 'map' }} />} onPress={leave}>
            Back to trail map
          </ListItem>
        </FieldGroup.Section>
      )}
      {paused && (
        <FieldGroup.Section>
          <ListItem
            leading={<RowIcon name={{ ios: 'gobackward', android: 'replay' }} />}
            onPress={() => send('replay')}
          >
            Replay
          </ListItem>
          <ListItem leading={<RowIcon name={ROW_ICONS.camera} />} onPress={() => send('photo')}>
            Photo mode
          </ListItem>
          <ListItem
            leading={<RowIcon name={{ ios: 'stopwatch', android: 'timer' }} />}
            onPress={() => show(panel === 'times' ? undefined : 'times')}
          >
            {panel === 'times' ? 'Hide best times' : 'Best times'}
          </ListItem>
          {panel === 'times' &&
            paused.times.map((row) => (
              <ListItem
                key={row.id}
                onPress={() => startRun(row.id)}
                supportingText={<Supporting>{`Board ${row.board ?? '–'} · Skis ${row.skis ?? '–'}`}</Supporting>}
                trailing={<RowIcon name={{ ios: 'play', android: 'play_arrow' }} />}
              >
                {row.name}
              </ListItem>
            ))}
          <ListItem leading={<RowIcon name={ROW_ICONS.filter} />} onPress={() => send('tuner')}>
            Tuner
          </ListItem>
        </FieldGroup.Section>
      )}
      <FieldGroup.Section title="Riding">
        <ListItem onPress={() => send('camera')} supportingText={<Supporting>{state.camera}</Supporting>}>
          Change camera
        </ListItem>
        <ListItem onPress={() => send('gear')}>{state.skis ? 'Switch to snowboard' : 'Switch to skis'}</ListItem>
        <Switch label="Headlamp" value={state.lamp} onValueChange={() => send('lamp')} />
        <Switch label="Falls" value={state.falls} onValueChange={() => send('falls')} />
      </FieldGroup.Section>
      <RideWeather conditions={conditions} changeConditions={changeConditions} />
      <FieldGroup.Section title="Audio">
        <Switch label="Sound" value={state.sound} onValueChange={() => send('sound')} />
        <Switch label="Wind sound" value={state.wind} onValueChange={() => send('wind')} />
      </FieldGroup.Section>
      <FieldGroup.Section>
        <ListItem
          leading={<RowIcon name={{ ios: 'hand.draw', android: 'touch_app' }} />}
          onPress={() => show(panel === 'controls' ? undefined : 'controls')}
        >
          {panel === 'controls' ? 'Hide controls' : 'How to ride'}
        </ListItem>
        {panel === 'controls' && (
          <FieldGroup.SectionFooter>
            <Text>
              {
                'Steer with your left thumb. Push up to tuck or skate. Pull down to brake. Drag the view to look around.\n\nHold Jump and release to leap. Use Switch to ride backwards or Grab in the air. Hold Boost to accelerate.\n\nTap Wing to open or fold it. Steer to bank, push up to dive and pull down to flare.'
              }
            </Text>
          </FieldGroup.SectionFooter>
        )}
      </FieldGroup.Section>
      {display && (
        <FieldGroup.Section title="Renderer">
          <ListItem>{display.label}</ListItem>
          {display.reason && (
            <FieldGroup.SectionFooter>
              <Text>{display.reason}</Text>
            </FieldGroup.SectionFooter>
          )}
        </FieldGroup.Section>
      )}
      <HillCredits id={id} />
    </Sheet>
  )
}
