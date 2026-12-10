import type { ParcelWorkerReply as Reply } from './parcelProtocol'
import { screenParcel, type ParcelInput, type ParcelScreen } from './screen'

export type ParcelWorkerReply = Reply<ParcelScreen>

self.addEventListener('message', (event: MessageEvent<ParcelInput>) => {
  // Each parcel owns its worker. The view terminates it when the selection changes.
  const signal = AbortSignal.timeout(20_000)
  void screenParcel(event.data, signal).then(
    (result) => self.postMessage({ result } satisfies ParcelWorkerReply),
    () =>
      self.postMessage({
        error: 'The parcel review could not finish. Retry the City layers.',
      } satisfies ParcelWorkerReply),
  )
})
