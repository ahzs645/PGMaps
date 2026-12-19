import { memo, useEffect, useRef, useState } from 'react'
import { ActivityIndicator, AppState, Modal, StyleSheet, Text, View } from 'react-native'
import { FieldGroup, ListItem, Switch } from '@expo/ui'
import { StatusBar } from 'expo-status-bar'
import { SafeAreaProvider, useSafeAreaFrame, useSafeAreaInsets } from 'react-native-safe-area-context'
import { ActionButton } from '../components/MapChrome'
import { RideButton, nativeThumbs } from '../components/native/RideButton'
import { Sheet } from '../components/native/Sheet'
import { Supporting } from '../components/native/Supporting'
import { useLiveAction } from '../components/useLiveAction'
import { useTheme } from '../components/theme'
import { readRideFile } from './storage'
import { HillCredits } from './HillCredits'
import type { SkiId } from './catalogue'
import SkiRide from './SkiRide'
import type { FieldCommand, RideControlState, RideHandle, SendCommand, ThumbPhase } from './rideControls'

// Changes to charge and boost should only redraw the controls, never send props back to the game.
const Game = memo(SkiRide)
const dom = {
  style: { flex: 1 },
  scrollEnabled: false,
  automaticallyAdjustContentInsets: false,
  contentInsetAdjustmentBehavior: 'never' as const,
  unstable_useExpoModulesBridge: false,
}
type Props = { id: SkiId; run: string | null; close(): void }

export function RideScreen(props: Props) {
  const [options, showOptions] = useState(false)
  return (
    <Modal
      visible
      presentationStyle="fullScreen"
      supportedOrientations={['portrait', 'landscape']}
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={() => (options ? showOptions(false) : props.close())}
    >
      {/* The map below a full-screen modal can keep its old insets when the phone rotates. */}
      <SafeAreaProvider>
        <RideSurface {...props} options={options} showOptions={showOptions} />
      </SafeAreaProvider>
    </Modal>
  )
}

function RideSurface({
  id,
  run,
  close,
  options,
  showOptions,
}: Props & { options: boolean; showOptions(value: boolean): void }) {
  const theme = useTheme()
  const insets = useSafeAreaInsets()
  const game = useRef<RideHandle>(null)
  const [state, setState] = useState<RideControlState>()
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  const [active, setActive] = useState(AppState.currentState === 'active')
  const [paused, pause] = useState(false)
  const playing = active && !paused && !options
  const read = useLiveAction((name: string) => readRideFile(id, name))
  const controls = useLiveAction(async (next: RideControlState) => setState(next))
  const report = useLiveAction(async (status: 'close' | 'ready' | 'failed', message?: string) => {
    if (status === 'close') close()
    else if (status === 'ready') setReady(true)
    else setError(message || 'Could not load this hill.')
  })
  const send = useLiveAction((action: FieldCommand, phase?: ThumbPhase) => {
    if (phase) game.current?.command?.(action, phase)
    else game.current?.command?.(action)
  })
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => setActive(state === 'active'))
    return () => subscription.remove()
  }, [])
  useEffect(() => {
    if (ready || error) return
    const timer = setTimeout(
      () => setError('The simulator took too long to start. Return to the map and try again.'),
      60000,
    )
    return () => clearTimeout(timer)
  }, [ready, error])
  return (
    <>
      {/* iOS captures the previous status bar as the modal opens. Hide it once play starts. */}
      {ready && !error && <StatusBar hidden style="light" />}
      <View style={{ flex: 1, backgroundColor: theme.tableSurface }}>
        {!error && (
          <View style={StyleSheet.absoluteFill} pointerEvents={playing ? 'auto' : 'none'}>
            <Game
              ref={game}
              id={id}
              run={run}
              nativeThumbs={nativeThumbs}
              insets={insets}
              active={playing}
              dom={dom}
              read={read}
              report={report}
              controls={controls}
            />
          </View>
        )}
        {ready && !error && state && (state.visible || paused || options) && (
          <>
            <View pointerEvents="box-none" style={[StyleSheet.absoluteFill, insets]}>
              <View style={styles.toolbar}>
                <RideButton
                  action={paused ? 'play' : 'pause'}
                  label={paused ? 'Resume ride' : 'Pause ride'}
                  prominent={paused}
                  onPress={() => pause(!paused)}
                />
                <RideButton
                  action="retry"
                  label="Return to start"
                  onPress={() => {
                    send('respawn')
                    pause(false)
                  }}
                />
                <RideButton action="pack" label="Back to trail map" onPress={close} />
                <RideButton action="options" label="Ride options and map credits" onPress={() => showOptions(true)} />
              </View>
              {playing && nativeThumbs && <Thumbs state={state} send={send} />}
            </View>
            <Sheet visible={options} title="Ride options" onClose={() => showOptions(false)}>
              <FieldGroup.Section>
                <Switch label="Sound" value={state.sound} onValueChange={() => send('sound')} />
                <Switch label="Wind sound" value={state.wind} onValueChange={() => send('wind')} />
                <Switch label="Headlamp" value={state.lamp} onValueChange={() => send('lamp')} />
                <Switch label="Falls" value={state.falls} onValueChange={() => send('falls')} />
                <ListItem onPress={() => send('camera')} supportingText={<Supporting>{state.camera}</Supporting>}>
                  Change camera
                </ListItem>
                <ListItem onPress={() => send('gear')}>
                  {state.skis ? 'Switch to snowboard' : 'Switch to skis'}
                </ListItem>
                <ListItem
                  onPress={() => {
                    showOptions(false)
                    pause(false)
                    send('pause')
                  }}
                >
                  Controls, replay and best times
                </ListItem>
              </FieldGroup.Section>
              <HillCredits id={id} />
            </Sheet>
          </>
        )}
        {!ready || error ? (
          <View style={[StyleSheet.absoluteFill, styles.loading, { backgroundColor: theme.tableSurface }]}>
            {!error && <ActivityIndicator color={theme.tint} />}
            <Text style={{ color: theme.label, textAlign: 'center' }}>{error || 'Preparing the ride…'}</Text>
            <ActionButton symbol="pack" label="Back to trail map" onPress={close} />
          </View>
        ) : null}
      </View>
    </>
  )
}

function Thumbs({ state, send }: { state: RideControlState; send: SendCommand }) {
  const { width, height } = useSafeAreaFrame()
  const grab = state.grab ? 'Grab' : 'Switch'
  const short = width >= 560 && height < 420
  return (
    <View style={[styles.thumbs, short && styles.short]} pointerEvents="box-none">
      {state.lift ? (
        <RideButton action="lift" caption={state.lift} label={state.lift} onPress={() => send('lift')} />
      ) : null}
      <View style={styles.actions} pointerEvents="box-none">
        <View style={styles.pair} pointerEvents="box-none">
          <RideButton
            action="wing"
            caption={state.wing === 'Ready' ? 'Wing' : state.wing}
            prominent={state.flying}
            label={state.flying ? 'Fold wing' : 'Open wing'}
            onPress={() => send('wing')}
          />
          <RideButton action="grab" caption={grab} label={grab} onHold={(phase) => send('grab', phase)} />
        </View>
        <View style={styles.pair} pointerEvents="box-none">
          <RideButton
            action="boost"
            caption="Boost"
            meter={state.boost}
            label="Hold to boost"
            onHold={(phase) => send('boost', phase)}
          />
          <RideButton
            action="jump"
            caption="Jump"
            prominent
            meter={state.charge || -1}
            label="Jump, hold to charge"
            onHold={(phase) => send('jump', phase)}
          />
        </View>
      </View>
    </View>
  )
}
const styles = StyleSheet.create({
  loading: { alignItems: 'center', justifyContent: 'center', gap: 18, padding: 32 },
  toolbar: { position: 'absolute', top: 8, left: 10, flexDirection: 'row', gap: 4 },
  thumbs: { position: 'absolute', right: 12, bottom: 14, gap: 12 },
  short: { flexDirection: 'row', alignItems: 'flex-end' },
  actions: { gap: 12 },
  pair: { flexDirection: 'row', gap: 12 },
})
