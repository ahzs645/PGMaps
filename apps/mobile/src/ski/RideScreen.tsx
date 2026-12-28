import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { fromByteArray, toByteArray } from 'base64-js'
import { ActivityIndicator, AppState, Modal, StyleSheet, Text, View } from 'react-native'
import { StatusBar } from 'expo-status-bar'
import { SafeAreaProvider, useSafeAreaFrame, useSafeAreaInsets } from 'react-native-safe-area-context'
import { ActionButton } from '../components/MapChrome'
import { RideButton, nativeThumbs } from '../components/native/RideButton'
import { Glass } from '../components/Glass'
import { useLiveAction } from '../components/useLiveAction'
import { useTheme } from '../components/theme'
import { rideNames } from './catalogue'
import type { OpenHillFiles } from './storage'
import type { HillCredit } from './trails'
import { shareTable } from '../features/map/shareTable'
import { RideMenu } from './RideMenu'
import {
  type RidePause,
  type FieldCommand,
  type RideControlState,
  type RideHandle,
  type SendCommand,
  type ThumbPhase,
} from './rideControls'
import type { RideSettings } from './RideSettings'
import type { RideDisplay } from './rideEngine'
import SkiRide from './SkiRide'
import type { PlannedRide } from './loadRide'

// Changes to charge and boost should only redraw the controls, never send props back to the game.
const Game = memo(SkiRide)
// Why the other renderer is not drawing holds for every ride: say it once while the app is open.
const told = new Set<string>()
const dom = {
  style: { flex: 1 },
  scrollEnabled: false,
  automaticallyAdjustContentInsets: false,
  contentInsetAdjustmentBehavior: 'never' as const,
  unstable_useExpoModulesBridge: false,
}
type Props = RideSettings & {
  place: { lng: number; lat: number }
  files: OpenHillFiles
  credits: HillCredit[]
  plan?: PlannedRide
  run: string | null
  close(): void
}

export function RideScreen(props: Props) {
  const [options, showOptions] = useState(false)
  const [attempt, retry] = useState(0)
  return (
    <Modal
      visible
      presentationStyle="overFullScreen"
      supportedOrientations={['portrait', 'landscape']}
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={() => (options ? showOptions(false) : props.close())}
    >
      {/* The map below a full-screen modal can keep its old insets when the phone rotates. */}
      <SafeAreaProvider>
        <RideSurface
          key={attempt}
          {...props}
          retry={() => retry(attempt + 1)}
          options={options}
          showOptions={showOptions}
        />
      </SafeAreaProvider>
    </Modal>
  )
}

function RideSurface({
  preferEngine,
  place,
  conditions,
  changeConditions,
  files,
  credits,
  run,
  plan,
  retry,
  close,
  options,
  showOptions,
}: Props & { retry(): void; options: boolean; showOptions(value: boolean): void }) {
  const theme = useTheme()
  const insets = useSafeAreaInsets()
  const game = useRef<RideHandle>(null)
  const [state, setState] = useState<RideControlState>()
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  const [active, setActive] = useState(AppState.currentState === 'active')
  const [paused, setPaused] = useState<RidePause | null>(null)
  const [display, setDisplay] = useState<RideDisplay>()
  const [notice, setNotice] = useState(false)
  const [loading, setLoading] = useState('')
  const pause = useLiveAction(async (snapshot: RidePause | null) => {
    showOptions(false)
    setPaused(snapshot)
  })
  const renderer = useLiveAction(async (next: RideDisplay) => setDisplay(next))
  const picture = useLiveAction((url: string, name: string) =>
    shareTable(name.replace(/\.png$/, ''), [toByteArray(url.slice(url.indexOf(',') + 1))], 'png', 'picture'),
  )
  useEffect(() => {
    if (!ready || !display?.reason || told.has(display.reason)) return
    told.add(display.reason)
    setNotice(true)
    const timer = setTimeout(() => setNotice(false), 5500)
    return () => clearTimeout(timer)
  }, [ready, display])
  const playing = active && !paused && !options
  const transfer = useRef<AbortController | null>(null)
  const [loaded, setLoaded] = useState(0)
  const read = useLiveAction(async (name: string) => {
    // The web view can start over, when iOS takes its memory back or a file changes: it reads the hill again.
    if (!transfer.current || transfer.current.signal.aborted) transfer.current = new AbortController()
    const controller = transfer.current
    const bytes = await files.bytes(name, controller.signal)
    setLoaded((count) => count + 1)
    return fromByteArray(bytes)
  })
  const controls = useLiveAction(async (next: RideControlState) => setState(next))
  const report = useLiveAction(async (status: 'close' | 'ready' | 'failed' | 'loading', message?: string) => {
    if (status === 'close') close()
    else if (status === 'loading') setLoading(message ?? '')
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
    // Give the worker its full startup and fallback window after reading the hill.
    const timer = setTimeout(() => setError('The simulator took too long to start.'), 90000)
    return () => clearTimeout(timer)
  }, [ready, error, loading])
  useEffect(() => {
    if (!ready && !error) return () => transfer.current?.abort()
  }, [ready, error])
  const { id, offline } = files
  const names = useMemo(() => rideNames(files.hill), [files])
  // The trail map's own file comes with the simulator's.
  const fileCount = names.length + 1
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
              plan={plan}
              names={names}
              nativeThumbs={nativeThumbs}
              preferEngine={preferEngine}
              place={place}
              conditions={conditions}
              display={renderer}
              picture={picture}
              pause={pause}
              insets={insets}
              active={playing}
              dom={dom}
              read={read}
              report={report}
              controls={controls}
            />
          </View>
        )}
        {ready && !error && state && (
          <>
            {playing && state.visible && (
              <View pointerEvents="box-none" style={[StyleSheet.absoluteFill, insets]}>
                <View style={styles.toolbar}>
                  <RideButton action="pause" label="Pause ride" onPress={() => send('pause')} />
                  <RideButton action="retry" label="Return to start" onPress={() => send('respawn')} />
                  <RideButton action="pack" label="Back to trail map" onPress={close} />
                  <RideButton action="options" label="Ride options and map credits" onPress={() => showOptions(true)} />
                </View>
                {nativeThumbs && <Thumbs state={state} send={send} />}
              </View>
            )}
            <RideMenu
              conditions={conditions}
              changeConditions={changeConditions}
              credits={credits}
              state={state}
              paused={paused}
              display={display}
              options={options}
              send={send}
              closeOptions={() => showOptions(false)}
              leave={close}
              startRun={(runId) => game.current?.startRun?.(runId)}
            />
            {notice && playing && state.visible && display?.reason && (
              <View pointerEvents="none" style={[styles.notice, { top: insets.top + 194 }]}>
                <Glass style={styles.reason}>
                  <Text style={{ color: theme.label, textAlign: 'center' }}>
                    {display.reason} Using {display.label}.
                  </Text>
                </Glass>
              </View>
            )}
          </>
        )}
        {!ready || error ? (
          <View style={[StyleSheet.absoluteFill, styles.loading, { backgroundColor: theme.tableSurface }]}>
            {!error && <ActivityIndicator color={theme.tint} />}
            <Text style={{ color: theme.label, textAlign: 'center' }}>
              {error ||
                (!offline && loaded < fileCount
                  ? `Loading the ride… ${loaded} of ${fileCount}`
                  : loading || 'Preparing the ride…')}
            </Text>
            {!!error && (
              <>
                <Text style={{ color: theme.secondaryLabel, textAlign: 'center' }}>
                  {offline
                    ? 'If this keeps happening, remove this hill from the phone and save it again.'
                    : 'Check your connection and try again.'}
                </Text>
                <ActionButton symbol="retry" label="Try again" onPress={retry} />
              </>
            )}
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
  notice: { position: 'absolute', left: 22, right: 22, alignItems: 'center' },
  reason: { padding: 12, borderRadius: 18 },
  loading: { alignItems: 'center', justifyContent: 'center', gap: 18, padding: 32 },
  toolbar: { position: 'absolute', top: 8, left: 10, flexDirection: 'row', gap: 4 },
  thumbs: { position: 'absolute', right: 12, bottom: 14, gap: 12 },
  short: { flexDirection: 'row', alignItems: 'flex-end' },
  actions: { gap: 12 },
  pair: { flexDirection: 'row', gap: 12 },
})
