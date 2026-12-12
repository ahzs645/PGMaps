import { useEffect, useState } from 'react'
import { Alert, AppState as Life } from 'react-native'
import { FieldGroup, ListItem, Text } from '@expo/ui'
import { Input } from '../field/Fields'
import { surveyId } from '../field/survey'
import type { AppState } from '../storage/state'
import { progress, registered, clearRoute, startRoute, finishRoute, stopRoute } from './background'
import { receiverFix } from './receiver'
import type { Fix } from './useLocation'

type Update = (edit: (s: AppState) => AppState) => Promise<void>
export function useTracking(update: Update) {
  const [session, set] = useState<ReturnType<typeof progress>>(null)
  const [busy, lock] = useState(false)
  const [endpoint, connect] = useState('')
  const [status, report] = useState('')
  const [fix, receive] = useState<Fix | null>(null)
  const [issue, fail] = useState('')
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
  useEffect(() => {
    let active = true
    async function refresh() {
      try {
        const running = await registered()
        if (!active) return
        const route = progress()
        set(route && !running ? { ...route, stopped: 1 } : route)
        if (running && !route) await stopRoute()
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
        ? setInterval(() => {
            if (Life.currentState === 'active') void refresh()
          }, 5000)
        : undefined
    return () => {
      active = false
      sub.remove()
      clearInterval(timer)
    }
  }, [session?.id, session?.stopped])
  async function run(action: () => Promise<void>) {
    if (busy) return
    lock(true)
    try {
      await action()
      fail('')
    } catch (e) {
      Alert.alert('Background track', String(e))
    } finally {
      lock(false)
      set(progress())
    }
  }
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
    start: () => void run(startRoute),
    clear: () => void run(clearRoute),
    finish: () =>
      void run(async () => {
        const survey = await finishRoute()
        await update((s) => ({
          ...s,
          surveys: [survey, ...(s.surveys ?? []).filter((v) => surveyId(v) !== survey.id)],
        }))
        await clearRoute()
        Alert.alert('Track saved', survey.points.length + ' fixes saved in Field notes.')
      }),
  }
}
export function Tracking({ tracking: t }: { tracking: ReturnType<typeof useTracking> }) {
  const [url, write] = useState('')
  return (
    <>
      <FieldGroup.Section title="Background track">
        {t.issue ? <Text>{t.issue}</Text> : null}
        {t.session ? (
          <>
            <Text>{(t.session.stopped ? 'Stopped' : 'Recording') + ' · ' + t.session.count + ' fixes'}</Text>
            {t.session.problem ? <Text>{t.session.problem}</Text> : null}
            <ListItem testID="stop-background" onPress={t.busy ? undefined : t.finish}>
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
          <ListItem
            testID="start-background"
            onPress={
              t.busy || t.endpoint
                ? undefined
                : () =>
                    Alert.alert(
                      'Record while the screen is locked?',
                      'Phone GPS will record your route on this device until you stop in Measurements or reach 5,000 fixes. This uses more battery. Closing the app can interrupt recording.',
                      [{ text: 'Cancel' }, { text: 'Continue', onPress: t.start }],
                    )
            }
          >
            Start background track…
          </ListItem>
        )}
        <Text>Uses phone GPS. Open Measurements to stop. Tracks stay on this device until shared.</Text>
      </FieldGroup.Section>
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
