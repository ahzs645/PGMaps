/**
 * The phone's own taps for what the crew just did: a press on a map control, a saved observation, a
 * refusal. Never awaited and never allowed to fail an action: a phone with haptics off, or without
 * the hardware, answers nothing.
 */
import * as Haptics from 'expo-haptics'

const quiet = (tap: Promise<void>) => void tap.catch(() => {})

export const haptic = {
  /** A control on the map was pressed. */
  press: () => quiet(Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)),
  /** A choice changed (a check, a pack, a basemap). */
  select: () => quiet(Haptics.selectionAsync()),
  /** Something was kept: an observation saved, a pack opened. */
  done: () => quiet(Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)),
  /** Something was removed, or is about to be. */
  warn: () => quiet(Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning)),
  /** The action was refused. */
  refused: () => quiet(Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)),
}
