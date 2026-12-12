/**
 * The Expo side of `appUpdates.ts`: what `expo-updates` reports about the running code, a check the
 * crew starts, and a restart only when the crew asks for it. With updates off (no EAS project yet)
 * nothing here calls the network.
 */
import Constants from 'expo-constants'
import * as Updates from 'expo-updates'
import { useCallback, useMemo, useState } from 'react'
import { aboutView, checkAndDownload, type AboutView, type Running, type UpdateActivity } from './appUpdates'

export function useAppUpdates(flushWrites: () => Promise<void>): {
  about: AboutView
  check(): void
  restart(): void
} {
  const status = Updates.useUpdates()
  const [activity, setActivity] = useState<UpdateActivity>({ kind: 'idle' })

  const running = useMemo<Running>(() => {
    const now = status.currentlyRunning
    return {
      version: Constants.expoConfig?.version ?? 'unknown',
      // EAS increments CFBundleVersion on the builder, independently of the JS manifest.
      buildNumber: Constants.platform?.ios?.buildNumber,
      variant: Constants.expoConfig?.extra?.testflight
        ? 'TestFlight'
        : String(Constants.expoConfig?.extra?.appVariant ?? 'production'),
      enabled: Updates.isEnabled,
      development: __DEV__,
      embedded: now.isEmbeddedLaunch,
      updateId: now.updateId ?? null,
      createdAt: now.createdAt ?? null,
      channel: now.channel ?? null,
      runtimeVersion: now.runtimeVersion ?? null,
      emergency: now.isEmergencyLaunch,
    }
  }, [status.currentlyRunning])

  // An update the launch-time check downloaded in the background is offered the same way as one
  // the crew asked for.
  const shown: UpdateActivity =
    activity.kind === 'restarting' || activity.kind === 'checking'
      ? activity
      : status.isUpdatePending
        ? { kind: 'pending', rollback: status.downloadedUpdate?.type === Updates.UpdateInfoType.ROLLBACK }
        : activity

  const check = useCallback(() => {
    if (!Updates.isEnabled || __DEV__) return
    setActivity({ kind: 'checking' })
    void checkAndDownload(Updates).then((outcome) =>
      setActivity(
        outcome.kind === 'current'
          ? { kind: 'current', at: new Date() }
          : outcome.kind === 'failed'
            ? { kind: 'failed', message: outcome.message }
            : { kind: 'pending', rollback: outcome.rollback },
      ),
    )
  }, [])

  const restart = useCallback(() => {
    if (!Updates.isEnabled || __DEV__) return
    setActivity({ kind: 'restarting' })
    // Every edit is written before the restart, so nothing recorded is lost.
    void flushWrites()
      .then(() => Updates.reloadAsync())
      .catch((error: unknown) =>
        setActivity({
          kind: 'failed',
          message: `Could not restart: ${error instanceof Error ? error.message : String(error)}`,
        }),
      )
  }, [flushWrites])

  return { about: aboutView(running, shown), check, restart }
}
