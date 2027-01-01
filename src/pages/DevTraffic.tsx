import { useState, useEffect } from 'react'
import type { Database } from 'sql.js'
import { Button } from '@/components/ui/button'
import { openTraffic } from './dev-traffic/database'
import { Volumes } from './dev-traffic/Volumes'
import { Analysis } from './dev-traffic/Analysis'
import { views, type View } from './dev-traffic/ViewPicker'

import { useSearchParams } from 'react-router-dom'
export default function DevTraffic() {
  const [params, setParams] = useSearchParams()
  const view = views.find((v) => v.value === params.get('view'))?.value ?? 'volumes'
  const [db, setDb] = useState<Database>()
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    let active: Database | undefined
    openTraffic(controller.signal)
      .then((database) => {
        if (controller.signal.aborted) {
          database.close()
          return
        }
        active = database
        setDb(database)
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true)
      })
    return () => {
      controller.abort()
      active?.close()
    }
  }, [attempt])
  function onView(next: View) {
    const url = new URLSearchParams(params)
    if (next === 'volumes') url.delete('view')
    else url.set('view', next)
    setParams(url)
  }
  if (!db)
    return (
      <div role="status" className="grid h-full place-content-center gap-3 text-center text-sm">
        {failed ? (
          <>
            <p>The traffic database could not be opened.</p>
            <Button
              onClick={() => {
                setFailed(false)
                setAttempt((a) => a + 1)
              }}
            >
              Retry
            </Button>
          </>
        ) : (
          <p>Opening traffic counts…</p>
        )}
      </div>
    )
  return view === 'volumes' ? (
    <Volumes db={db} onView={onView} />
  ) : (
    <Analysis key={view} db={db} view={view} onView={onView} />
  )
}
