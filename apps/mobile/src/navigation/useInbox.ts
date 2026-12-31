import { releaseDocument } from '../native/documents'
import { record } from '../features/diagnostics/log'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Alert, Linking } from 'react-native'
import { File, Paths } from 'expo-file-system'
import { enqueue, nextIncoming, incomingGpx, incomingLink, type Incoming, type InboxReady } from './inbox'

export function useInbox(ready: InboxReady, libraryOpen: boolean, handle: (request: Incoming) => Promise<void>) {
  const [queue, setQueue] = useState<Incoming[]>([])
  const [launch, setLaunch] = useState<'pending' | 'linked' | 'home'>('pending')
  const running = useRef(false)
  const handledLaunch = useRef(false)
  const add = useCallback((request: Incoming) => setQueue((q) => enqueue(q, request)), [])
  useEffect(() => {
    let active = true
    const receive = (url: string | null | undefined) => {
      const request = url && (url.startsWith('file:') ? incomingGpx(url, Paths.document.uri) : incomingLink(url))
      if (active && request) {
        setLaunch('linked')
        add(request)
      }
    }
    const sub = Linking.addEventListener('url', (e) => receive(e.url))
    void Linking.getInitialURL()
      .then((url) => {
        // Fast Refresh can reinstall the listener while a project is still
        // open. Replaying its launch link would queue a second sheet.
        if (!active || handledLaunch.current) return
        handledLaunch.current = true
        receive(url)
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLaunch((previous) => (previous === 'pending' ? 'home' : previous))
      })
    return () => {
      active = false
      sub.remove()
    }
  }, [add])

  const first = nextIncoming(queue, ready, libraryOpen)
  useEffect(() => {
    if (!first || running.current) return
    running.current = true
    void handle(first)
      .catch((e) => {
        record('incoming')
        return new Promise<void>((resolve) =>
          Alert.alert('Cannot open item', e instanceof Error ? e.message : 'Try opening the item again.', [
            { text: 'OK', onPress: () => resolve() },
          ]),
        )
      })
      .finally(() => {
        if (first.kind === 'notes' || first.kind === 'form') releaseDocument(first.url)
        if (first.kind === 'gpx') {
          try {
            new File(first.url).delete()
          } catch {
            // iOS may already have reclaimed its temporary Inbox copy.
          }
        }
        running.current = false
        setQueue((q) => q.filter((item) => item !== first))
      })
  }, [first, handle])
  return { add, pending: queue.length, launch }
}
