import { loadStation, type StationReply, type StationRequest } from './level3'

const worker = self as unknown as {
  onmessage: (event: MessageEvent<StationRequest>) => void
  postMessage: (reply: StationReply) => void
}

worker.onmessage = async ({ data }) => {
  try {
    worker.postMessage(await loadStation(data))
  } catch (error) {
    worker.postMessage({ error: error instanceof Error ? error.message : 'Unable to read Level III data.' })
  }
}
