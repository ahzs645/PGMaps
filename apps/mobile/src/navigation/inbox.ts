import { readPhoneLink, type Destination } from '@/lib/mapApps/links'

export type Incoming =
  | { kind: 'map'; url: string; destination: Destination }
  | { kind: 'field'; url: string; pasted?: boolean }
  | { kind: 'notes'; url: string; name: string }
  | { kind: 'form'; url: string; name: string }

export function incomingLink(url: string): Incoming | undefined {
  if (url.length > 8192) return
  const destination = readPhoneLink(url)
  if (destination) return { kind: 'map', url, destination }
  if (/^pgmaps-field(?:-preview|-dev)?:\/\/field#field=/.test(url)) return { kind: 'field', url }
}

// A file URI must come from the document picker. A deep link must never name a file
// in the sandbox. Keep the queue in memory since links may carry private locations.
export function fromLibrary(item: Incoming) {
  return item.kind === 'form' || item.kind === 'notes' || (item.kind === 'field' && item.pasted)
}

export function enqueue(queue: Incoming[], request: Incoming) {
  if (
    queue.some((q) => q.url === request.url && q.kind === request.kind && !!fromLibrary(q) === !!fromLibrary(request))
  )
    return queue
  return [...queue, request]
}
