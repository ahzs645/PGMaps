import { readPoint } from '../shell/handoff'
import { ANY_SLOPE, defaults, fromLngLat, LAND, stages, type Grid, type Limits, type Stage } from './model'

export interface Settings extends Limits {
  stage: Stage
  plan: boolean
  cell: number | null
}

export const initial: Settings = { ...defaults, stage: 'result', plan: false, cell: null }

export function settings(params: URLSearchParams, grid: Grid): Settings {
  const number = (key: 'wind' | 'solar' | 'distance' | 'slope', min: number, max: number, step: number) => {
    const value = Number(params.get(key))
    return value >= min && value <= max && Number.isInteger(value * (1 / step)) ? value : defaults[key]
  }
  const stage = stages.find((id) => id === params.get('stage')) ?? initial.stage
  const resource = params.get('resource')
  const point = readPoint(params)
  const cell = params.has('cell') ? Number(params.get('cell')) : point ? fromLngLat(grid, ...point) : null
  return {
    stage,
    resource: resource === 'wind' || resource === 'solar' ? resource : 'either',
    wind: number('wind', 4, 10, 0.1),
    solar: number('solar', 700, 1300, 100),
    distance: number('distance', 1, 100, 1),
    slope: number('slope', 2, ANY_SLOPE, 1),
    parks: params.get('parks') !== '0',
    plan: params.get('plan') === '1',
    cell: cell !== null && Number.isInteger(cell) && grid.flags[cell] & LAND ? cell : null,
  }
}

export function patch(params: URLSearchParams, changes: Partial<Settings>) {
  const next = new URLSearchParams(params)
  if ('cell' in changes) next.delete('point')
  for (const key of Object.keys(changes) as (keyof Settings)[]) {
    const value = changes[key]
    if (value == null || value === initial[key]) next.delete(key)
    else next.set(key, typeof value === 'boolean' ? (value ? '1' : '0') : String(value))
  }
  return next
}
