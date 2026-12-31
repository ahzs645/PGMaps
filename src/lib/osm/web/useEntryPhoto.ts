import { useEffect, useState } from 'react'
import { photoNameUrl, photoUrl, readPhoto, readPhotoName, type EntryPhoto } from '../photo'

const read = new Map<string, Promise<EntryPhoto | null>>()

async function json(url: string): Promise<unknown> {
  const response = await fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(20_000) })
  if (!response.ok) throw Error(`Wikimedia answered ${response.status}.`)
  return response.json()
}

function photoOf(entry: string): Promise<EntryPhoto | null> {
  const known = read.get(entry)
  if (known) return known
  const asked = (async () => {
    const name = readPhotoName(await json(photoNameUrl(entry)))
    return (name && readPhoto(await json(photoUrl(name)))) || null
  })()
  read.set(entry, asked)
  // With no connection now there may be one the next time the card opens.
  asked.catch(() => read.delete(entry))
  return asked
}

/** The photo of an open card. `undefined` while it is looked for, `null` when there is none to show. */
export function useEntryPhoto(entry: string | undefined): EntryPhoto | null | undefined {
  const [found, setFound] = useState<{ entry: string; photo: EntryPhoto | null } | null>(null)
  useEffect(() => {
    if (!entry) return
    let left = false
    photoOf(entry)
      .catch(() => null)
      .then((photo) => {
        if (!left) setFound({ entry, photo })
      })
    return () => {
      left = true
    }
  }, [entry])
  return !entry ? null : found?.entry === entry ? found.photo : undefined
}
