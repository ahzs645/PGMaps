import { useCallback, useEffect, useState } from 'react'
import { AskMap } from '@/components/ask-map/AskMap'
import { EXAMPLE_QUESTIONS, ROAD_TRIP } from '@/lib/askMap/examples'
import type { Position } from '@/lib/askMap/types'

const CENTER: Position = [-122.75, 53.9]

/** The ask-the-map demo: a plain map, a box to ask it things, and examples. `?ask=` opens it on a question. */
export default function DevAskMap() {
  const [initialQuestion] = useState(() => new URLSearchParams(window.location.search).get('ask')?.slice(0, 200))
  useEffect(() => {
    const title = document.title
    document.title = 'Ask the map · PG Maps'
    return () => {
      document.title = title
    }
  }, [])
  // The address follows the last question, so a copied link asks it again.
  const remember = useCallback((question: string | null) => {
    const url = new URL(window.location.href)
    if (question) url.searchParams.set('ask', question)
    else url.searchParams.delete('ask')
    window.history.replaceState(window.history.state, '', url)
  }, [])
  return (
    <AskMap
      center={CENTER}
      zoom={5}
      examples={EXAMPLE_QUESTIONS}
      tour={ROAD_TRIP}
      initialQuestion={initialQuestion}
      onAsk={remember}
    />
  )
}
