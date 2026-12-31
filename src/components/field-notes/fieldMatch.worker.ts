import type { SearchInput } from './matchTypes'
import { searchScene } from './sceneSearch'
self.onmessage = ({ data }: MessageEvent<SearchInput>) => {
  const send = (result: unknown) => self.postMessage(result)
  void searchScene(data, new AbortController().signal, (progress) => send({ progress })).then(
    (suggestion) => send({ suggestion }),
    (e) => send({ error: String(e.message) }),
  )
}
