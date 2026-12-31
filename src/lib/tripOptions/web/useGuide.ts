/** A guide page out of the zip kept with a trip, ready to show. */
import { strFromU8 } from 'fflate'
import { useEffect, useState } from 'react'
import { readPackageFiles } from '../files'
import { guideDocument, guideKind, guidePictures } from '../guides'
import { readKeptPackage } from './tripOptionsStore'

export type ReadGuide =
  | { state: 'reading' }
  /** The trip came without its package, or the package has no such file. */
  | { state: 'missing' }
  /** The address of a page for a frame, which goes when the guide is left. */
  | { state: 'page'; url: string }
  | { state: 'words'; text: string }

export async function readPackageFile(tripId: string, file: string): Promise<Uint8Array | null> {
  const pack = await readKeptPackage(tripId)
  return (pack && readPackageFiles(pack.bytes, pack.root, [file]).get(file)) ?? null
}

async function readGuide(tripId: string, file: string): Promise<{ page: string } | { text: string } | null> {
  const pack = await readKeptPackage(tripId)
  const data = pack && readPackageFiles(pack.bytes, pack.root, [file]).get(file)
  if (!data) return null
  const text = strFromU8(data)
  if (guideKind(file) !== 'page') return { text }
  const pictures = guidePictures(text, file)
  return {
    page: guideDocument(
      text,
      file,
      pictures.length ? readPackageFiles(pack.bytes, pack.root, pictures) : new Map<string, Uint8Array>(),
    ),
  }
}

/** Give the component that calls this the guide as its `key`: it reads one. */
export function useGuide(tripId: string, file: string): ReadGuide {
  const [read, setRead] = useState<ReadGuide>({ state: 'reading' })
  useEffect(() => {
    let url: string | undefined
    let left = false
    readGuide(tripId, file).then(
      (guide) => {
        if (left) return
        if (guide && 'page' in guide) {
          url = URL.createObjectURL(new Blob([guide.page], { type: 'text/html' }))
          setRead({ state: 'page', url })
        } else setRead(guide ? { state: 'words', text: guide.text } : { state: 'missing' })
      },
      () => left || setRead({ state: 'missing' }),
    )
    return () => {
      left = true
      if (url) URL.revokeObjectURL(url)
    }
  }, [tripId, file])
  return read
}
