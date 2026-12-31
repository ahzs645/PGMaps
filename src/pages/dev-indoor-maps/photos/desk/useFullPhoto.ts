import { useEffect, useState } from 'react'
import { photoFile } from '../libraryStore'

/** Long enough that going quickly from photo to photo fetches none on the way. */
const REST_MS = 200

/** The open photo's own file, once it is here: the small picture stands in for it until then. */
export function useFullPhoto(id: string | undefined): string | undefined {
  const [full, setFull] = useState<{ id: string; url: string }>()
  useEffect(() => {
    if (!id) return
    let url = ''
    let live = true
    const timer = window.setTimeout(async () => {
      const file = await photoFile(id).catch(() => undefined)
      // Not every browser can show a HEIC, and one of those has its small picture.
      if (!live || !file || /hei[cf]/i.test(file.name + file.type)) return
      url = URL.createObjectURL(file)
      setFull({ id, url })
    }, REST_MS)
    return () => {
      live = false
      window.clearTimeout(timer)
      if (url) URL.revokeObjectURL(url)
    }
  }, [id])
  return full?.id === id ? full?.url : undefined
}
