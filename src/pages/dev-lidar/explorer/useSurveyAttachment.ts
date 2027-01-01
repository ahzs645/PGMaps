import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { openSurvey, releaseSurvey, type LocalSurvey } from './surveyFile'

/**
 * A failed or cancelled check must not replace an active plot. Only explicit
 * detail requests extend the embedded Nazko overview in place. The normal file
 * picker switches to the newly verified survey and its own plot list.
 */
export function useSurveyAttachment(example?: LocalSurvey) {
  const input = useRef<HTMLInputElement>(null)
  const afterDetail = useRef<(() => void) | undefined>(undefined)
  const active = useRef<AbortController | undefined>(undefined)
  const [attached, setAttached] = useState<{ file: LocalSurvey; detail: boolean }>()
  const [checking, setChecking] = useState('')
  const [message, setMessage] = useState('')
  const survey = useMemo(() => {
    if (example && attached?.detail) return { ...example, tiles: attached.file.tiles }
    return attached?.file ?? example
  }, [example, attached])
  useEffect(() => () => releaseSurvey(attached?.file), [attached])
  useEffect(() => () => active.current?.abort(), [])
  const cancel = useCallback(() => {
    active.current?.abort()
    active.current = undefined
    afterDetail.current = undefined
    setChecking('')
  }, [])
  const choose = (onReady?: () => void) => {
    if (active.current) return
    afterDetail.current = onReady
    input.current?.click()
  }
  const load = async (file: File, onOpen: (survey: LocalSurvey) => void) => {
    const onDetail = afterDetail.current
    cancel()
    const controller = new AbortController()
    active.current = controller
    setChecking('Reading the survey directory…')
    setMessage('')
    try {
      const next = await openSurvey(file, controller.signal, (part, total) => {
        if (active.current === controller && !controller.signal.aborted)
          setChecking('Checking the local survey · ' + part + ' of ' + total)
      })
      if (controller.signal.aborted) {
        releaseSurvey(next)
        return
      }
      setAttached({ file: next, detail: !!onDetail })
      if (onDetail) onDetail()
      else onOpen(next)
    } catch (e) {
      if (!controller.signal.aborted) setMessage(e instanceof Error ? e.message : 'Unable to open the survey')
    } finally {
      if (active.current === controller) {
        active.current = undefined
        setChecking('')
      }
    }
  }
  const close = () => {
    cancel()
    setAttached(undefined)
  }
  return {
    input,
    survey,
    checking,
    message,
    setMessage,
    attached: !!attached,
    attach: () => choose(),
    attachDetail: (ready: () => void) => choose(ready),
    load,
    cancel,
    close,
  }
}
