/** The supports of every power line in the twin, from what is known of each: scanned, mapped or only assumed. */
import { powerRoute, type Support } from '@pgmaps/geo-toolkit/calculations/power-lines'
import { lineLength, metresBetween, stationAlong } from '@pgmaps/geo-toolkit/calculations/corridor-geometry'
import type { Point, SpanProfile, TwinSupports } from './model'
import { sources } from './sources'
import { spanTrees, type TallTreePlace } from './tallTrees'
import type { Sample, Study } from '../surveys'

/** Sag for a span nobody measured, set to match the four scanned ones. Never a rating. */
const assumedSag = (metres: number) => 0.000087 * metres ** 2
const metresOf = (value: number, digits = 1) => `${value.toFixed(digits)} m`

/** Typical shapes by voltage. The towers stand where they are mapped; their size is assumed. */
const shapes = {
  500: {
    label: 'Delta frame, one 500 kV circuit',
    design: 'delta',
    height: 40,
    attachments: [
      [-11, 33],
      [0, 33],
      [11, 33],
    ],
  },
  138: {
    label: 'Pole, one 138 kV circuit',
    design: 'pole',
    height: 22,
    attachments: [
      [-2.4, 17],
      [2.4, 17],
      [0, 21],
    ],
  },
} satisfies Record<number, { label: string } & Pick<Support, 'design' | 'height' | 'attachments'>>

/** The trees read beside each scanned span, worked out once. */
function treesBeside(route: TwinSupports['route'], tall?: TallTreePlace): TwinSupports['tallTrees'] {
  const spans = tall?.spans.map((_, index) => spanTrees(tall, index, route[index].bearing))
  return spans && ((index) => spans[index] ?? null)
}

export function mappedSupports(points: readonly Point[], voltage: keyof typeof shapes): TwinSupports {
  const { label, ...shape } = shapes[voltage]
  const route = powerRoute(
    points.map((point, i): Support => {
      const next = points[i + 1]
      return {
        ...shape,
        point,
        sag: next && shape.attachments.map(() => assumedSag(metresBetween(point, next))),
      }
    }),
  )
  return {
    route,
    name: (index) => `T-${index + 1}`,
    design: label,
    known: () => ({ place: 'Mapped', size: 'Assumed' }),
    source: sources.osm,
    notes: 'The place of each tower is mapped. Its size and the sag of its wires are assumed from the voltage.',
  }
}

/** The line west of Prince George: 25 mapped towers, the first five and their four spans fitted to a scan. */
export function scannedSupports(study: Study, tall?: TallTreePlace): TwinSupports {
  const points = study.nodes.map((node) => node.point)
  const route = powerRoute(
    points.map((point, i): Support => {
      const check = study.checks[i]
      const height = check?.height ?? 31
      const next = points[i + 1]
      const attachments = [-12, 0, 12].map((x, band): Point => {
        const [left, right] = [study.spans[i - 1]?.bands[band], study.spans[i]?.bands[band]]
        // Where two fitted spans meet, take the middle of their two estimates.
        const top = left && right ? (left.end + right.start) / 2 : (left?.end ?? right?.start)
        return [x, check && top !== undefined ? top - check.ground : height - 6]
      })
      return {
        point,
        design: 'delta',
        height,
        attachments,
        sag:
          next &&
          attachments.map((_, band) => study.spans[i]?.bands[band].sag ?? assumedSag(metresBetween(point, next))),
      }
    }),
  )
  return {
    route,
    name: (index) => `T-${index + 1}`,
    design: 'Delta frame',
    known: (index) => ({ place: 'Mapped', size: study.checks[index] ? 'Measured' : 'Assumed' }),
    facts: (index) => {
      const check = study.checks[index]
      return check
        ? [
            ['Map to 2024 scan', metresOf(check.offset, 2)],
            ['2019 scan to 2024', metresOf(check.repeat, 2)],
          ]
        : []
    },
    scanGround: (index) => study.checks[index]?.ground ?? null,
    profile: (index) => {
      const span = study.spans[index]
      return span
        ? {
            taken: 'July 2024',
            length: route[index].span!,
            wires: span.bands.map(({ start, end, sag }) => ({ start, end, sag })),
            middle: 1,
            ground: span.ground,
            trees: span.gaps.filter((gap) => gap !== null),
            returns: [],
          }
        : null
    },
    tallTrees: treesBeside(route, tall),
    canopy: true,
    source: sources.lidar,
    notes:
      'Each tower is mapped in OpenStreetMap. Two laser scans, 2019 and 2024, checked the first five and the wires of the first four spans. The rest use an assumed 31 m frame.',
  }
}

/** Five poles and three wires found in one 2021 laser tile beside the McBride line. */
export function poleSupports(sample: Sample, tall?: TallTreePlace): TwinSupports {
  const { poles, spans } = sample
  const route = powerRoute(
    poles.map((pole, i): Support => {
      const [before, after] = [spans[i - 1]?.wires, spans[i]?.wires]
      const attachments = [0, 1, 2].map((wire): Point => {
        const ends = [before && [before[wire].y1, before[wire].z1], after && [after[wire].y0, after[wire].z0]].filter(
          (end) => end !== undefined,
        )
        const [left, top] = [0, 1].map((k) => ends.reduce((sum, end) => sum + end[k], 0) / ends.length)
        // The survey measures left of the line; the models measure right.
        return [-left, top - pole.ground]
      })
      return {
        point: pole.point,
        design: 'pole',
        height: Math.max(...attachments.map(([, height]) => height)) + 0.3,
        attachments,
        sag: after?.map((wire) => wire.sag),
      }
    }),
  )
  return {
    route,
    name: (index) => `P0${index + 1}`,
    design: 'Pole, three wires',
    known: () => ({ place: 'Measured', size: 'Measured' }),
    facts: (index) => [
      ['From the public route', metresOf(poles[index].offset, 0)],
      ...(spans[index]
        ? ([
            ['Returns used for the fit', String(spans[index].wires.reduce((sum, wire) => sum + wire.training, 0))],
            ['Returns kept to check it', String(spans[index].wires.reduce((sum, wire) => sum + wire.held, 0))],
          ] as [string, string][])
        : []),
    ],
    scanGround: (index) => poles[index].ground,
    profile: (index): SpanProfile | null => {
      const span = spans[index]
      return span
        ? {
            taken: 'July 2021',
            length: span.length,
            wires: span.wires.map(({ z0, z1, sag }) => ({ start: z0, end: z1, sag })),
            middle: 1,
            ground: span.terrain,
            trees: [],
            returns: span.observed.flatMap((z, i) => (z === null ? [] : [{ t: (i + 0.5) / span.observed.length, z }])),
          }
        : null
    },
    tallTrees: treesBeside(route, tall),
    source: sources.lidar2021,
    notes:
      'The scan has no labels: these are five likely poles and three wire traces. A thinner wire about 3 m under them shows too, and was not fitted. This may be a separate line from the public route beside it; its owner and voltage are not known.',
  }
}

/** The public McBride route has no towers on record, so these are evenly spaced stand-ins. */
export function simulatedSupports(path: readonly Point[]): TwinSupports {
  const length = lineLength(path)
  const count = Math.round(length / 350)
  const attachments: Point[] = [
    [-8.6, 22],
    [8.6, 22],
    [-7.8, 29],
    [7.8, 29],
    [-6.8, 36],
    [6.8, 36],
    [-4, 44],
    [4, 44],
  ]
  const route = powerRoute(
    Array.from(
      { length: count + 1 },
      (_, i): Support => ({
        point: stationAlong(path, (length * i) / count).point,
        design: 'lattice',
        height: 44,
        attachments,
        sag: i < count ? [8, 8, 8, 8, 8, 8, 5, 5] : undefined,
      }),
    ),
  )
  return {
    route,
    name: (index) => `T-${index + 1}`,
    design: 'Steel lattice',
    known: () => ({ place: 'Simulated', size: 'Simulated' }),
    source: sources.transmission,
    notes: 'The province maps this route but not its towers. Places, sizes and sag are simulated, 350 m apart.',
  }
}
