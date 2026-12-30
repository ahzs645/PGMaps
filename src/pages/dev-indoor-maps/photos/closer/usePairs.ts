/** Compares pairs of photos point by point in this browser, and keeps what each two share for as long as the page is open. */
import { useCallback, useEffect, useRef, useState } from 'react'
import { openPhotoFeatureMatcher } from '@/lib/photoMatching/photoFeatureClient'
import { picturePixels } from '../../campusPhotoFile'
import { pairKey, type PairPoints, type Size } from './pairs'

/** A long table is told of what was found this often, milliseconds: each time all that shows it is drawn again. */
const TELL = 400

export function usePairs(pictures: ReadonlyMap<string, Blob>) {
  const [pairs, setPairs] = useState<ReadonlyMap<string, PairPoints>>(new Map())
  /** How far it has come, from 0 to 1. */
  const [share, setShare] = useState<number>()
  const [trouble, setTrouble] = useState('')
  const work = useRef<AbortController>(undefined)
  useEffect(() => () => work.current?.abort(), [])
  const stop = useCallback(() => work.current?.abort(), [])
  /** Compares these, in place of what it was doing. */
  const compare = useCallback(
    async (list: readonly (readonly [string, string])[]) => {
      work.current?.abort()
      const control = new AbortController()
      work.current = control
      const { signal } = control
      setTrouble('')
      setShare(0)
      const matcher = openPhotoFeatureMatcher(signal)
      const found = new Map<string, PairPoints>()
      const sizes = new Map<string, Size>()
      let told = performance.now()
      const tell = (done: number) => {
        told = performance.now()
        const some = [...found]
        found.clear()
        setPairs((was) => new Map([...was, ...some]))
        if (!signal.aborted) setShare(done)
      }
      // The matcher keeps what it read of each photo it was sent.
      const frame = async (id: string) => {
        if (sizes.has(id)) return { key: id }
        const pixels = await picturePixels(pictures.get(id)!)
        sizes.set(id, { width: pixels.width, height: pixels.height })
        return { key: id, pixels }
      }
      try {
        for (const [i, pair] of list.entries()) {
          signal.throwIfAborted()
          const [a, b] = [...pair].sort()
          if (!pictures.has(a) || !pictures.has(b)) continue
          const { matches } = await matcher.match({ reference: await frame(a), target: await frame(b) })
          found.set(pairKey(a, b), { matches, sizes: [sizes.get(a)!, sizes.get(b)!] })
          if (performance.now() - told > TELL) tell((i + 1) / list.length)
        }
      } catch (error) {
        if (!signal.aborted) setTrouble(error instanceof Error ? error.message : 'The photos could not be compared.')
      } finally {
        matcher.close()
        tell(1)
        // Another comparison may have taken its place.
        if (work.current === control) setShare(undefined)
      }
    },
    [pictures],
  )
  return { pairs, share, trouble, compare, stop }
}
export type Pairs = ReturnType<typeof usePairs>
