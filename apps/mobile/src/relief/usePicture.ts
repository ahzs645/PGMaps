import { useEffect, useState } from 'react'
import { File, Paths } from 'expo-file-system'
import { randomUUID } from 'expo-crypto'

export interface Picture<Subject, Extra> {
  subject: Subject
  key: string
  /** A file in the temporary cache: the native image source reads no bytes from JavaScript. */
  url: string
  extra: Extra
  /** Changes with the subject, for a source that must not show one place's picture over another. */
  place: number
}

/** Draw a grid as a PNG for the map, off the current gesture. The latest picture is kept while a
 * new one is drawn or the layer is hidden. Temporary files go on replacement and close.
 * `key` names everything the drawing depends on; null draws nothing.
 * `keep` holds the last picture when the subject changes, until the next is ready. */
export function usePicture<Subject, Extra = undefined>(
  subject: Subject | undefined,
  key: string | null,
  name: string,
  draw: (subject: Subject, signal: AbortSignal) => Promise<{ png: Uint8Array; extra: Extra }>,
  keep = false,
) {
  const [image, setImage] = useState<Picture<Subject, Extra>>()
  const [failure, fail] = useState<string>()
  const [attempt, retry] = useState(0)
  // A hidden picture can be reused for this subject, but must not pin the
  // previous one's elevation array after a switch.
  if (image && image.subject !== subject && (!keep || !subject)) setImage(undefined)
  const current = image && (keep ? !!subject : image.subject === subject) ? image : undefined
  const ready = !!current && current.subject === subject && current.key === key
  useEffect(() => {
    if (!subject || key === null || ready) return
    const stop = new AbortController()
    const timer = setTimeout(() => {
      draw(subject, stop.signal).then(
        ({ png, extra }) => {
          if (stop.signal.aborted) return
          try {
            const file = new File(Paths.cache, name + '-' + randomUUID() + '.png')
            file.write(png)
            setImage((last) => ({
              subject,
              key,
              url: file.uri,
              extra,
              place: last?.subject === subject ? last.place : (last?.place ?? 0) + 1,
            }))
            fail(undefined)
          } catch {
            fail(key)
          }
        },
        () => {
          if (!stop.signal.aborted) fail(key)
        },
      )
    }, 80)
    return () => {
      clearTimeout(timer)
      stop.abort()
    }
  }, [subject, key, ready, name, draw, attempt])
  useEffect(
    () => () => {
      if (current) {
        const file = new File(current.url)
        try {
          if (file.exists) file.delete()
        } catch {
          // This URL lives only in the temporary cache. Cleanup can race OS eviction.
        }
      }
    },
    [current],
  )
  return {
    image: current,
    ready,
    error: key !== null && key === failure,
    retry: () => {
      fail(undefined)
      retry(attempt + 1)
    },
  }
}
