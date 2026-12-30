import { useEffect, useMemo, useState, useRef } from 'react'
import { Alert, AppState as Life } from 'react-native'
import { FieldGroup, ListItem, Text } from '@expo/ui'
import { Input } from '../field/Fields'
import { recordingLimit, surveyId, type Survey } from '../field/survey'
import { saveToLibrary, surveyItem } from '../library/save'
import type { AppState } from '../storage/state'
import {
  chooseWalkAlerts,
  recoverInterrupted,
  progress,
  registered,
  clearRoute,
  startRoute,
  finishRoute,
  stopRoute,
  type RecordingChoice,
  type RecordedRoute,
} from './background'
import type { TripProps } from '@/lib/library/hooks/useHikeTrip'
import { allowAlerts } from './walkAlerts'
import { receiverFix } from './receiver'
import type { Fix } from './useLocation'
import { formatClock, formatTrackDistance } from '@/lib/activity/format'
import type { ActivitySettings } from '@/lib/activity/settings'
import { wantsAlerts, type WalkRoute } from '@/lib/activity/walkAlerts'
import type { DistanceUnits } from '@/lib/activity/trackStats'
import { ActivityStatsSection, useActivityStats, useNow } from './ActivityPanel'

/** Past this many fixes the screen reads the journal and its statistics less often. */
const LONG_RECORDING = 5000

type Update = (edit: (s: AppState) => AppState) => Promise<void>
/** `settings` and `units` are what a new recording starts with; changed alerts also reach a running one. */
export function useTracking(update: Update, settings?: ActivitySettings, units: DistanceUnits = 'metric') {
  const [session, set] = useState<ReturnType<typeof progress>>(null)
  const working = useRef(false)
  const [busy, lock] = useState(false)
  const [endpoint, connect] = useState('')
  const [status, report] = useState('')
  const [fix, receive] = useState<Fix | null>(null)
  const [issue, fail] = useState('')
  // The tracks the last Stop and save kept, offered once to the library.
  const [finished, keep] = useState<readonly Survey[]>([])
  useEffect(() => {
    if (!endpoint) return
    let socket: WebSocket
    try {
      socket = new WebSocket(endpoint)
    } catch {
      report('Invalid receiver address.')
      return
    }
    report('Connecting to receiver…')
    let active = true
    socket.onopen = () => {
      if (active) report('Waiting for a GPSD position…')
    }
    socket.onmessage = (e) => {
      if (!active) return
      const next = receiverFix(e.data, Date.now())
      if (next) receive((prev) => (!prev || prev.at < next.at ? next : prev))
    }
    socket.onerror = socket.onclose = () => {
      if (active) {
        receive(null)
        report('Receiver disconnected. Disconnect to return to phone GPS.')
      }
    }
    const expiry = setInterval(() => receive((prev) => (prev && Date.now() - prev.at <= 15000 ? prev : null)), 1000)
    return () => {
      active = false
      clearInterval(expiry)
      socket.close()
    }
  }, [endpoint])
  const resume = useRef(() => {})
  const long = (session?.count ?? 0) > LONG_RECORDING
  useEffect(() => {
    let active = true
    async function refresh() {
      try {
        const running = await registered()
        if (!active || working.current) return
        if (!running && recoverInterrupted())
          Alert.alert(
            'Recording was interrupted',
            'Every fix up to then is kept. Resume to carry on in a new section of the same track, or open Measurements to save it.',
            [
              { text: 'Not now', style: 'cancel' },
              { text: 'Resume', onPress: () => resume.current() },
            ],
          )
        const route = progress()
        set(route)
        if (running && (!route || route.stopped)) await stopRoute()
      } catch (e) {
        if (active) fail(String(e))
      }
    }
    void refresh()
    const sub = Life.addEventListener('change', (s) => {
      if (s === 'active') void refresh()
    })
    const timer =
      session && !session.stopped
        ? setInterval(
            () => {
              if (Life.currentState === 'active') void refresh()
            },
            long ? 15_000 : 5000,
          )
        : undefined
    return () => {
      active = false
      sub.remove()
      clearInterval(timer)
    }
  }, [session?.id, session?.stopped, long])
  const alerts = settings?.walkAlerts
  const recording = session?.id
  useEffect(() => {
    if (recording) void chooseWalkAlerts({ alerts, units }).catch((e) => fail(String(e)))
  }, [recording, alerts, units])
  async function run(action: () => Promise<void>) {
    if (working.current) return
    working.current = true
    lock(true)
    try {
      await action()
      fail('')
    } catch (e) {
      Alert.alert('Background track', String(e))
    } finally {
      working.current = false
      lock(false)
      try {
        set(progress())
      } catch (e) {
        fail(String(e))
      }
    }
  }
  useEffect(() => {
    resume.current = () => void run(() => startRoute(true))
  })
  return {
    session,
    busy,
    endpoint,
    status,
    fix,
    issue,
    connect: (url: string) => {
      receive(null)
      connect(url)
    },
    /** Asks first, then records in the background, following a planned walk when there is one. */
    start: (walk?: RecordedRoute) => {
      const choice: RecordingChoice = {
        activity: walk ? 'hike' : (settings?.activity ?? 'hike'),
        policy: settings?.fixPolicy,
        alerts,
        units,
        walk,
      }
      confirmRecording(walk, () => {
        void run(async () => {
          keep([])
          await startRoute(false, choice)
          if (!walk?.library && !wantsAlerts(alerts, walk)) return
          // The phone may refuse to hold the turn-back alert until it is allowed: set it again.
          if (await allowAlerts().catch(() => false)) await chooseWalkAlerts({ alerts, units })
          else
            Alert.alert(
              'Recording without buzzes',
              'Allow notifications for PGMaps Field in the phone’s settings to feel the walk alerts.',
            )
        })
      })
    },
    pause: () => void run(stopRoute),
    resume: () => void run(() => startRoute(true)),
    clear: () => void run(clearRoute),
    finished,
    /** Saves the finished track's sections to the library (each matched by content) and says how it went. */
    saveFinished: async () => {
      const said = await Promise.all(finished.map((track) => saveToLibrary(track)))
      keep([])
      return said.every((m) => m === said[0]) ? said[0] : 'Saved to your library.'
    },
    finishTrail: ({ store, item, stats }: TripProps, complete: boolean) =>
      void run(async () => {
        const current = progress()
        if (!current || current.walk?.library?.id !== item.id || current.walk.library.hash !== item.contentHash)
          throw Error('Reopen the original hike or save the recording in Measurements.')
        const sections = await finishRoute()
        const final = progress()
        if (!final || final.id !== current.id) throw Error('Recording changed. Review it in Measurements.')
        const save = async () => {
          const at = new Date(final.started).toISOString()
          const tracks = sections.map((s, i) => ({
            ...surveyItem(s),
            title:
              item.title.slice(0, 75) + ' · ' + at.slice(0, 16) + ' UTC' + (sections.length > 1 ? ' · ' + (i + 1) : ''),
            tags: ['Hike recording'],
          }))
          if (complete)
            await store.checkIn(
              item.id,
              'Hike completed',
              at,
              {
                seconds: Math.round(final.elapsed / 1000),
                metres: stats.lengthMetres,
                climb: stats.gainMetres ?? undefined,
              },
              tracks,
            )
          else await store.save(tracks, { dedupe: true })
          await clearRoute()
          Alert.alert(
            'Saved to library',
            tracks.length + ' section(s) saved.' + (complete ? ' Hike marked completed.' : ''),
          )
        }
        if (final.isolated) {
          const confirmed = await new Promise<boolean>((resolve) =>
            Alert.alert(
              'Save complete sections?',
              'Isolated fixes cannot form a line and will be left out.',
              [
                { text: 'Cancel', onPress: () => resolve(false) },
                { text: 'Save sections', onPress: () => resolve(true) },
              ],
              { cancelable: false },
            ),
          )
          if (!confirmed) return
        }
        await save()
      }),
    finish: () =>
      void run(async () => {
        const tracks = await finishRoute()
        await update((s) => ({
          ...s,
          surveys: [...tracks, ...(s.surveys ?? []).filter((v) => !tracks.some((track) => surveyId(v) === track.id))],
        }))
        await clearRoute()
        keep(tracks)
        Alert.alert('Track saved', tracks.reduce((n, s) => n + s.points.length, 0) + ' fixes saved in Field notes.')
      }),
  }
}
function confirmRecording(walk: WalkRoute | undefined, onContinue: () => void) {
  Alert.alert(
    walk ? 'Start this walk?' : 'Record while the screen is locked?',
    'Phone GPS will record your route on this device until you stop in Trails or Measurements or reach ' +
      recordingLimit.toLocaleString() +
      ' fixes, about three days of walking. This uses more battery. Allow background location for a locked screen. Force-closing can interrupt recording. Saved fixes remain on this device.' +
      (walk ? ' Walk alerts can be wrong: check the map and the trail signs.' : ''),
    [{ text: 'Cancel' }, { text: walk ? 'Start' : 'Continue', onPress: onContinue }],
  )
}
export function Tracking({
  tracking: t,
  settings,
  units = 'metric',
}: {
  tracking: ReturnType<typeof useTracking>
  settings?: ActivitySettings
  units?: DistanceUnits
}) {
  const [url, write] = useState('')
  const session = t.session
  const running = !!session && !session.stopped
  const now = useNow(running, (session?.count ?? 0) > LONG_RECORDING ? 15 : 1)
  const input = useMemo(() => (session ? { samples: session.samples, spans: session.spans } : null), [session])
  const stats = useActivityStats(input, session?.activity, units, session?.policy.id, now, session?.barometric)
  return (
    <>
      <FieldGroup.Section title="Background track">
        {t.issue ? <Text>{t.issue}</Text> : null}
        {t.session ? (
          <>
            <Text>{(t.session.stopped ? 'Paused' : 'Recording') + ' · ' + t.session.count + ' fixes'}</Text>
            {t.session.walk ? <Text>{'Following a planned walk · ' + t.session.walk.name}</Text> : null}
            {t.session.problem ? <Text>{t.session.problem}</Text> : null}
            <Text testID="background-summary">
              {stats
                ? formatClock(stats.movingMs) +
                  ' moving · ' +
                  formatClock(stats.elapsedMs) +
                  ' elapsed · ' +
                  formatTrackDistance(stats.distanceM, units)
                : t.session.duration +
                  ' active · ' +
                  (t.session.km >= 1 ? t.session.km.toFixed(2) + ' km' : Math.round(t.session.km * 1000) + ' m')}
            </Text>
            <Text>
              {t.session.last
                ? 'Last fix ' +
                  new Date(t.session.last.t).toLocaleTimeString() +
                  ' · ±' +
                  Math.round(t.session.last.accuracy) +
                  ' m'
                : 'Waiting for an accurate position'}
            </Text>
            {t.session.stopped ? (
              t.session.count < recordingLimit ? (
                <ListItem testID="resume-background" onPress={t.busy ? undefined : t.resume}>
                  Resume recording
                </ListItem>
              ) : (
                <Text>Recording limit reached. Save this track to start another.</Text>
              )
            ) : (
              <ListItem testID="pause-background" onPress={t.busy ? undefined : t.pause}>
                Pause recording
              </ListItem>
            )}
            <Text>
              Pauses separate the track into sections. A section needs two fixes to save, and a long one is saved in
              parts of 5,000 fixes.
            </Text>
            <ListItem
              testID="stop-background"
              onPress={
                t.busy
                  ? undefined
                  : t.session.isolated && t.session.tracks.length
                    ? () =>
                        Alert.alert(
                          'Save complete sections?',
                          'Isolated fixes cannot form a line and will be left out.',
                          [{ text: 'Cancel' }, { text: 'Save sections', onPress: t.finish }],
                        )
                    : t.finish
              }
            >
              Stop and save track
            </ListItem>
            <ListItem
              onPress={
                t.busy
                  ? undefined
                  : () =>
                      Alert.alert('Discard background track?', 'This removes the unsaved route.', [
                        { text: 'Cancel' },
                        { text: 'Stop and discard', style: 'destructive', onPress: t.clear },
                      ])
              }
            >
              Stop and discard…
            </ListItem>
          </>
        ) : (
          <ListItem testID="start-background" onPress={t.busy || t.endpoint ? undefined : () => t.start()}>
            Start background track…
          </ListItem>
        )}
        {!t.session && t.finished.length ? (
          <ListItem
            testID="library-save-background-track"
            onPress={() =>
              void t
                .saveFinished()
                .then((message) => Alert.alert('Library', message))
                .catch((e: Error) => Alert.alert('Library', e.message))
            }
          >
            Save the finished track to library
          </ListItem>
        ) : null}
        <Text>Uses phone GPS. Open Measurements to stop. Tracks stay on this device until shared.</Text>
      </FieldGroup.Section>
      {session && stats && stats.fixes > 0 ? (
        <ActivityStatsSection
          id="background-stats"
          title="Background track statistics"
          stats={stats}
          autoPause={!!settings?.autoPause}
        />
      ) : null}
      <FieldGroup.Section title="External GNSS">
        {t.endpoint ? (
          <>
            <Text>{t.fix ? 'External fix · ±' + t.fix.accuracyM?.toFixed(1) + ' m' : t.status}</Text>
            <ListItem onPress={() => t.connect('')}>Disconnect receiver</ListItem>
          </>
        ) : (
          <>
            <Input label="wss://receiver.example/positions" initial={url} change={write} max={512} />
            <ListItem
              onPress={!t.session && /^wss:\/\/[^\s/@]+(?:\/[^\s]*)?$/.test(url) ? () => t.connect(url) : undefined}
            >
              Connect to GPSD bridge
            </ListItem>
            <Text>
              Foreground only. Use a trusted secure WebSocket sending GPSD TPV reports with time and horizontal error.
              No positions are sent back.
            </Text>
          </>
        )}
      </FieldGroup.Section>
    </>
  )
}
