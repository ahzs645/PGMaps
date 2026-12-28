import { useEffect, useState } from 'react'
import { fetchJson } from '@/lib/fetchJson'
import peopleUrl from './data/people.json?url'
import type { People } from './people'

let ready: Promise<People> | null = null
/** The counts beside the gas pipelines, read when a panel first needs them. `false` when they did not load. */
export function usePeople(wanted = true): People | null | false {
  const [people, setPeople] = useState<People | null | false>(null)
  useEffect(() => {
    if (!wanted) return
    let current = true
    ready ??= fetchJson<People>(peopleUrl)
    ready.then(
      (value) => current && setPeople(value),
      () => {
        ready = null
        if (current) setPeople(false)
      },
    )
    return () => {
      current = false
    }
  }, [wanted])
  return people
}
