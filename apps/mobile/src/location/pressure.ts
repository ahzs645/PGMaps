/**
 * The phone's barometer while a background track records (`docs/activity-recording.md`, **Barometer**).
 * It reaches the native module directly and optionally: a build from before it, a phone without the sensor
 * and a person who refuses Motion & Fitness all record as they always did, on GPS altitude.
 */
import { requireOptionalNativeModule } from 'expo'
import { validPressure } from '@/lib/activity/barometer'

type Barometer = {
  isAvailableAsync(): Promise<boolean>
  setUpdateInterval?(milliseconds: number): void | Promise<void>
  addListener(event: 'barometerDidUpdate', heard: (reading: { pressure: number }) => void): { remove(): void }
}
/** A reading older than this is not the pressure at a fix. */
const FRESH_MS = 15_000

let listening: { remove(): void } | undefined
let wanted = false
let heard: { at: number; hPa: number }[] = []

export function startPressure() {
  const barometer = requireOptionalNativeModule<Barometer>('ExpoBarometer')
  if (!barometer || wanted) return
  wanted = true
  heard = []
  void (async () => {
    if (!(await barometer.isAvailableAsync()) || !wanted) return
    await barometer.setUpdateInterval?.(1000)
    if (!wanted || listening) return
    listening = barometer.addListener('barometerDidUpdate', ({ pressure }) => {
      if (!validPressure(pressure)) return
      heard.push({ at: Date.now(), hPa: pressure })
      if (heard.length > 60) heard.shift()
    })
  })().catch((error: unknown) => console.warn('Barometer', error))
}

export function stopPressure() {
  wanted = false
  listening?.remove()
  listening = undefined
  heard = []
}

/** The mean pressure since the last fix took one, or null. The last reading stays, for a fix right after. */
export function takePressure(): number | null {
  const since = Date.now() - FRESH_MS
  const fresh = heard.filter((reading) => reading.at >= since)
  if (!fresh.length) return null
  heard = fresh.slice(-1)
  return fresh.reduce((sum, reading) => sum + reading.hPa, 0) / fresh.length
}
