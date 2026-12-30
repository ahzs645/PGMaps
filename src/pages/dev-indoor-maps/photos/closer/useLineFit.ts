/** How the lines of the model lie on the open photo, as its camera changes, and the camera that lays them there best. */
import { useEffect, useMemo, useRef, useState } from 'react'
import type { PhotoEdges } from '@/lib/photoMatching/lineFit'
import type { Camera } from '../../campusPhoto'
import { edgesOf, fittedLines, linesSeen, lineView, snapToLines, type Fitted, type LineModel, type Snapped } from './lineLook' // prettier-ignore

export function useLineFit({
  on,
  id,
  src,
  pose,
  stage,
  indoors,
  outdoors,
  inside,
}: Partial<LineModel> & {
  on: boolean
  /** The photo, and its picture. */
  id: string
  src?: string
  /** None while there is nothing to hold it against. */
  pose?: Camera
}) {
  const [read, setRead] = useState<{ key: string; edges?: PhotoEdges }>()
  const wide = pose?.width
  const high = pose?.height
  const key = [id, src, wide, high].join(' ')
  const now = useRef(pose)
  useEffect(() => {
    now.current = pose
  })
  const wanted = on && !!src && !!wide
  useEffect(() => {
    if (!wanted || !now.current) return
    let live = true
    // A photo that does not open has no edges, and the lines keep the look they have.
    edgesOf(src, now.current)
      .catch(() => undefined)
      .then((edges) => live && setRead({ key, edges }))
    return () => {
      live = false
    }
  }, [wanted, src, key])
  const edges = read?.key === key ? read.edges : undefined
  const model = useMemo(
    (): LineModel | undefined =>
      stage && (outdoors || inside) && (!indoors || inside) ? { stage, indoors, outdoors, inside } : undefined,
    [stage, indoors, outdoors, inside],
  )
  const [made, setMade] = useState<{ pose: Camera; fitted: Fitted }>()
  useEffect(() => {
    if (!on || !edges || !model || !pose) return
    // Once the camera rests: it is asked of the renderer.
    const wait = setTimeout(() => setMade({ pose, fitted: fittedLines(edges, linesSeen(model, lineView(pose))) }), 60)
    return () => clearTimeout(wait)
  }, [on, edges, model, pose])
  const fitted = on && made && made.pose === pose ? made.fitted : undefined

  const run = useRef<AbortController>(undefined)
  const [snapping, setSnapping] = useState(false)
  useEffect(() => () => run.current?.abort(), [id])
  const ready = !!edges && !!model && !!pose
  return {
    fitted,
    ready,
    snapping,
    /** Nothing when it was stopped, `none` when the lines in sight do not tell. */
    async snap(): Promise<Snapped | 'none' | undefined> {
      if (!edges || !model || !pose) return
      run.current?.abort()
      const control = (run.current = new AbortController())
      setSnapping(true)
      try {
        return (await snapToLines(edges, model, pose, control.signal)) ?? 'none'
      } catch (error) {
        if (!control.signal.aborted) throw error
        return
      } finally {
        if (run.current === control) setSnapping(false)
      }
    },
  }
}
