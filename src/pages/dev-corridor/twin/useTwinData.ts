import { useEffect, useState } from 'react'
import { fetchJson } from '@/lib/fetchJson'
import type { FireHistory, Sample, Study } from '../surveys'
import historyUrl from '../fire-history.json?url'
import sampleUrl from '../lidar-sample.json?url'
import studyUrl from '../prince-george.json?url'
import coldwaterUrl from './data/coldwater.json?url'
import forecastUrl from './data/forecast.json?url'
import landUrl from './data/land.json?url'
import recordUrl from './data/record.json?url'
import robsonUrl from './data/robson.json?url'
import stormsUrl from './data/storms.json?url'
import structuresUrl from './data/structures.json?url'
import shelleyUrl from './data/shelley.json?url'
import shuswapUrl from './data/shuswap.json?url'
import tallTreesUrl from './data/tall-trees.json?url'
import { buildTwin, type Twin, type TwinData } from './sites'

const pictures = import.meta.glob<string>('./data/*.jpg', { eager: true, import: 'default', query: '?url' })
const images = Object.fromEntries(
  Object.entries(pictures).map(([path, url]) => [path.slice('./data/'.length, -'.jpg'.length), url]),
)

let ready: Promise<Twin> | null = null
async function load(): Promise<Twin> {
  const [
    shuswap,
    coldwater,
    shelley,
    structures,
    robson,
    land,
    forecast,
    storms,
    record,
    study,
    sample,
    history,
    tallTrees,
  ] = await Promise.all([
    fetchJson<TwinData['shuswap']>(shuswapUrl),
    fetchJson<TwinData['coldwater']>(coldwaterUrl),
    fetchJson<TwinData['shelley']>(shelleyUrl),
    fetchJson<TwinData['structures']>(structuresUrl),
    fetchJson<TwinData['robson']>(robsonUrl),
    fetchJson<TwinData['land']>(landUrl),
    fetchJson<TwinData['forecast']>(forecastUrl),
    fetchJson<TwinData['storms']>(stormsUrl),
    fetchJson<NonNullable<TwinData['record']>>(recordUrl),
    fetchJson<Study>(studyUrl),
    fetchJson<Sample>(sampleUrl),
    fetchJson<FireHistory>(historyUrl),
    fetchJson<TwinData['tallTrees']>(tallTreesUrl),
  ])
  return buildTwin({
    shuswap,
    coldwater,
    shelley,
    structures,
    robson,
    land,
    forecast,
    storms,
    record,
    study,
    sample,
    history,
    tallTrees,
    images,
  })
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
