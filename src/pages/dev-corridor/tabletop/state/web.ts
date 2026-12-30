import * as Effect from 'effect/Effect'
import { powerAssembly, type PowerAssembly } from '@pgmaps/geo-toolkit/calculations/power-assembly'
import { readFamily, readFailure } from '@/lib/state/reads'
import { DataFiles } from '@/lib/state/services'
import downtown from '../../city/downtown.json?url'
import type { CityData } from '../../city/sceneData'
import gibraltar from '../grids/gibraltar.json?url'
import milligan from '../grids/milligan.json?url'
import willow from '../grids/willow.json?url'
import highland from '../grids/highland.json?url'
import fording from '../grids/fording.json?url'
import gibraltarShade from '../grids/gibraltar.jpg?url'
import milliganShade from '../grids/milligan.jpg?url'
import willowShade from '../grids/willow.jpg?url'
import fordingShade from '../grids/fording.jpg?url'
import { checkedGrid, isMine, type Ground, type Grid, type Model, type Mine } from '../catalogue'
import { checkedMap, frame, type SiteMap } from '../landmarks'

const paths: Record<Mine, string> = { gibraltar, milligan, willow, highland, fording }
const maps = import.meta.glob<string>('../grids/map-*.json', { eager: true, import: 'default', query: '?url' })
const photos = import.meta.glob<string>('../grids/photo-*.jpg', { eager: true, import: 'default', query: '?url' })
export const mapUrl = (site: Mine) => maps['../grids/map-' + site + '.json']
const shades: Partial<Record<Mine, string>> = {
  gibraltar: gibraltarShade,
  milligan: milliganShade,
  willow: willowShade,
  fording: fordingShade,
}

/** Lighting detail is optional. Missing texture bytes never hide usable ground. */
async function lightImage(data: Uint8Array) {
  const url = URL.createObjectURL(new Blob([Uint8Array.from(data)], { type: 'image/jpeg' }))
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    return image
  } finally {
    URL.revokeObjectURL(url)
  }
}
// Optional comparisons fail independently. Keep a working height model and exports
// available if a single map or satellite acquisition cannot be loaded.
export const mapAtom = readFamily('corridor:tabletop:map', (grid: ReturnType<typeof frame> | null) =>
  Effect.gen(function* () {
    if (!grid) return null
    const files = yield* DataFiles
    return yield* Effect.tryPromise({
      try: async (signal) => checkedMap(grid, await files.json<SiteMap>(mapUrl(grid.site), signal)),
      catch: readFailure,
    })
  }),
)
export const photoAtom = readFamily('corridor:tabletop:photo', (scene: string | null) =>
  Effect.gen(function* () {
    if (!scene) return null
    const files = yield* DataFiles
    return yield* Effect.tryPromise({
      try: async (signal) => lightImage(await files.bytes(photos['../grids/photo-' + scene + '.jpg'], signal)),
      catch: readFailure,
    })
  }),
)
export type Subject =
  | { kind: 'mine'; id: Mine; grid: Ground; shade?: HTMLImageElement }
  | { kind: 'city'; id: 'downtown'; data: CityData }
  | {
      kind: 'power'
      id: 'span' | 'tower'
      plan: PowerAssembly
      scan: string
      credit: string
      source: string
      height: number
      sag: number
      ground: number[]
    }

export const subjectAtom = readFamily('corridor:tabletop', (id: Model) =>
  Effect.gen(function* () {
    const files = yield* DataFiles
    return yield* Effect.tryPromise({
      try: async (signal): Promise<Subject> => {
        if (isMine(id)) {
          const path = shades[id]
          const [data, shade] = await Promise.all([
            files.json<Grid>(paths[id], signal),
            path && typeof Image !== 'undefined'
              ? files
                  .bytes(path, signal)
                  .then(lightImage)
                  .catch(() => undefined)
              : undefined,
          ])
          return { kind: 'mine', id, grid: checkedGrid(id, data), shade }
        }
        if (id === 'downtown') {
          const data = await files.json<CityData>(downtown, signal)
          if (!data.buildings.length || !data.roads.length) throw new Error('The downtown file is incomplete.')
          return { kind: 'city', id, data }
        }
        // Draw the very same scan-fitted span as 3D Parts, using the line's own
        // observations. A mine or downtown visit never loads its survey chunk.
        const { princeGeorgeLine, study } = await import('../../transmission')
        const plan = powerAssembly(princeGeorgeLine.path, 1, {
          start: study.checks[1].ground,
          end: id === 'span' ? study.checks[2].ground : undefined,
        })
        return {
          kind: 'power',
          id,
          plan,
          scan: study.scans[1],
          credit: study.attribution,
          source: study.source,
          height: study.checks[1].height,
          sag: study.spans[1].bands[1].sag,
          ground: study.spans[1].ground,
        }
      },
      catch: readFailure,
    })
  }),
)

/** Feature detection never requests camera access. Only an explicit user gesture does that. */
export const placementAtom = readFamily('corridor:tabletop:ar', (_: null) =>
  Effect.tryPromise({
    try: async () => {
      if (document.createElement('a').relList.supports?.('ar')) return 'quick-look' as const
      if (window.isSecureContext && (await navigator.xr?.isSessionSupported('immersive-ar'))) return 'webxr' as const
      return 'unavailable' as const
    },
    catch: readFailure,
  }),
)
