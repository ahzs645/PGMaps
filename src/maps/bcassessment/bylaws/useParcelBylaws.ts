import { useEffect, useState } from 'react'
import type { Property } from '../types'
import type { ParcelWorkerReply } from './parcelBylaws.worker'

export function useParcelBylaws(parcel: Property | null) {
  const geometry = parcel?.geometry
  const pid = parcel?.pid ?? null
  const id = parcel?.id
  const [attempt, setAttempt] = useState(0)
  const [response, setResponse] = useState<{
    id: string
    geometry: NonNullable<typeof geometry>
    attempt: number
    reply: ParcelWorkerReply
  }>()
  const reply =
    response && response.id === id && response.geometry === geometry && response.attempt === attempt
      ? response.reply
      : undefined

  useEffect(() => {
    if (!id || !geometry) return
    let active = true
    let worker: Worker | undefined
    const publish = (reply: ParcelWorkerReply) => {
      if (active) setResponse({ id, geometry, attempt, reply })
      worker?.terminate()
    }
    try {
      worker = new Worker(new URL('./parcelBylaws.worker.ts', import.meta.url), { type: 'module' })
      worker.onmessage = (event: MessageEvent<ParcelWorkerReply>) => publish(event.data)
      worker.onerror = () => publish({ error: 'The parcel review could not load.' })
      worker.postMessage({ geometry, pid })
    } catch {
      queueMicrotask(() => publish({ error: 'This browser could not start the parcel review.' }))
    }
    return () => {
      active = false
      worker?.terminate()
    }
  }, [id, geometry, pid, attempt])

  return {
    result: reply?.result,
    error: reply?.error,
    retry: () => setAttempt((n) => n + 1),
  }
}
