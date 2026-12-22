import { useEffect, useState } from 'react'
import { fetchJson } from '@/lib/fetchJson'
import { study } from '../surveys'
import coldwaterUrl from './data/coldwater.json?url'
import shelleyUrl from './data/shelley.json?url'
import shuswapUrl from './data/shuswap.json?url'
import { buildTwin, type Twin, type TwinData } from './sites'

const pictures = import.meta.glob<string>('./data/*.jpg', { eager: true, import: 'default', query: '?url' })
const images = Object.fromEntries(
  Object.entries(pictures).map(([path, url]) => [path.slice('./data/'.length, -'.jpg'.length), url]),
)

let ready: Promise<Twin> | null = null
async function load(): Promise<Twin> {
  const [shuswap, coldwater, shelley] = await Promise.all([
    fetchJson<TwinData['shuswap']>(shuswapUrl),
    fetchJson<TwinData['coldwater']>(coldwaterUrl),
    fetchJson<TwinData['shelley']>(shelleyUrl),
  ])
  return buildTwin({ shuswap, coldwater, shelley, study, images })
}

export function useTwinData() {
  const [twin, setTwin] = useState<Twin | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let current = true
    ready ??= load()
    ready.then(
      (value) => current && setTwin(value),
      () => {
        ready = null
        if (current) setFailed(true)
      },
    )
    return () => {
      current = false
    }
  }, [attempt])
  return {
    twin,
    failed,
    retry: () => {
      setFailed(false)
      setAttempt((old) => old + 1)
    },
  }
}
