/**
 * Buzzes on a recorded walk (`docs/activity-recording.md`, **Walk alerts**): local notifications, which sound
 * and vibrate with the screen locked, where the app's own haptics are not allowed to run. What to say and
 * when is `@/lib/activity/walkAlerts`; nothing is sent to a server.
 */
import * as Notifications from 'expo-notifications'
import { turnBackAlert, type WalkAlert } from '@/lib/activity/walkAlerts'

const channelId = 'walk-alerts'
const turnBackId = 'walk-turn-back'
/** The phone's own turn-back alert waits a little for a fix to give it first. */
const graceMs = 30_000

// Without a handler, a notification that arrives while the app is open is not shown.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
})

/** Asks to notify, once, when a recording has something to announce. False when the person said no. */
export async function allowAlerts(): Promise<boolean> {
  // Android 13 only asks once the app has a channel.
  await Notifications.setNotificationChannelAsync(channelId, {
    name: 'Walk alerts',
    importance: Notifications.AndroidImportance.HIGH,
    vibrationPattern: [0, 300, 150, 300],
  })
  if ((await Notifications.getPermissionsAsync()).granted) return true
  return (
    await Notifications.requestPermissionsAsync({
      ios: { allowAlert: true, allowSound: true, allowBadge: false },
    })
  ).granted
}

const content = ({ title, body }: Pick<WalkAlert, 'title' | 'body'>) => ({ title, body, sound: true })

/** Gives the alerts now. The turn-back one is skipped when the phone's own has already gone off. */
export async function giveAlerts(alerts: readonly WalkAlert[]) {
  for (const alert of alerts) {
    if (alert.kind === 'turn-back') {
      const waiting = await Notifications.getAllScheduledNotificationsAsync()
      if (!waiting.some((item) => item.identifier === turnBackId)) continue
      await cancelTurnBack()
    }
    await Notifications.scheduleNotificationAsync({ content: content(alert), trigger: { channelId } })
  }
}

/** Schedules the turn-back alert, replacing the last one, for a phone that hears no fix at that time. */
export async function scheduleTurnBack(minutes: number, delayMs: number) {
  await Notifications.scheduleNotificationAsync({
    identifier: turnBackId,
    content: content(turnBackAlert(minutes)),
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
      seconds: Math.max(1, Math.round((delayMs + graceMs) / 1000)),
      channelId,
    },
  })
}

export async function cancelTurnBack() {
  await Notifications.cancelScheduledNotificationAsync(turnBackId)
}
