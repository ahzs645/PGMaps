/**
 * The sky drawn over a skyline chart: the Sun and Moon where they stand, their paths through the day, the paths of
 * the solstices, equinoxes and lunar standstills, and the stars at night. An SVG group for inside the chart's own
 * `<svg>`, on the chart's scales; it takes no pointer events, so the chart keeps its own.
 */
import { memo, useId, useMemo } from 'react'
import { bodyPath, declinationPath, type SkyPoint } from '@pgmaps/geo-toolkit/calculations/ancient-sky'
import { cn } from '@/lib/utils'
import {
  dotsPath,
  labelsThatFit,
  labelWidth,
  pixelsPerAltitude,
  pixelsPerBearing,
  starRadius,
  stripPath,
  stripPixels,
  stripSky,
  type LabelBox,
  type SkyScale,
} from './skyGeometry'
import {
  ARC_LABEL,
  ARC_SHORT_LABEL,
  arcIsDashed,
  DEFAULT_SKY_SHOW,
  shownArcs,
  starsUp,
  type SkyShow,
  type SkyState,
  type Skyline,
} from './skyState'
import { ARC_DASH, ARC_WIDTH, DAY_PATH_WIDTH, MOON_STROKE, SUN_FILL, SUN_STROKE } from './skyStyle'
import { SkyMoon } from './SkyMoon'

export interface SkyOverlayProps {
  scale: SkyScale
  sky: SkyState
  show?: Partial<SkyShow>
  /** Hides what stands behind the ground. Without one the sky runs to the chart's foot. */
  skyline?: Skyline
  /** How many of the brightest named stars in view are labelled. */
  starNames?: number
  /** The smallest the Sun and Moon are drawn, pixels across the radius: below it they are marks, not to scale. */
  minRadius?: number
  className?: string
}

const FONT = 10
/** Text that reads over lines: an edge in the page's colour behind the letters. */
const LABEL_CLASS = 'fill-foreground stroke-background [paint-order:stroke]'

interface Label {
  key: string
  text: string
  x: number
  y: number
  box: LabelBox
}

function label(
  key: string,
  text: string,
  x: number,
  y: number,
  anchor: 'start' | 'middle' | 'end',
  { left: edge = 0, width }: Pick<SkyScale, 'left' | 'width'>,
): Label {
  const across = labelWidth(text, FONT)
  // Kept inside the chart: a label at the edge slides in rather than being cut.
  const left = Math.max(
    edge + 2,
    Math.min(width - across - 2, x - (anchor === 'end' ? across : anchor === 'middle' ? across / 2 : 0)),
  )
  const down = Math.max(FONT + 1, y)
  return { key, text, x: left, y: down, box: { x: left - 2, y: down - FONT, width: across + 4, height: FONT + 4 } }
}

/** A name beside a mark: on its right, or its left where the chart ends. */
const markLabel = (key: string, text: string, x: number, y: number, gap: number, room: SkyScale): Label =>
  x + gap + labelWidth(text, FONT) > room.width - 2
    ? label(key, text, x - gap, y + 3, 'end', room)
    : label(key, text, x + gap, y + 3, 'start', room)

/** Kept while its scale and sky stay the same, so reading a bearing redraws no stars. */
export const SkyOverlay = memo(function SkyOverlay({
  scale,
  sky,
  show: chosen,
  skyline,
  starNames = 8,
  minRadius = 5,
  className,
}: SkyOverlayProps) {
  const clip = useId()
  const show = { ...DEFAULT_SKY_SHOW, ...chosen }
  const { observer, dayStart, moment } = sky
  const { latitude } = observer

  const sunPath = useMemo(() => bodyPath('sun', dayStart, observer, { stepMinutes: 4 }), [dayStart, observer])
  const moonPath = useMemo(() => bodyPath('moon', dayStart, observer, { stepMinutes: 4 }), [dayStart, observer])
  const arcs = useMemo(
    () =>
      shownArcs(moment.year, show).map((arc) => ({
        ...arc,
        path: declinationPath(arc.declination, latitude, { parallax: arc.parallax, stepDegrees: 0.5 }),
      })),
    // The parts of `show` that choose arcs, not the object, which is new on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [moment.year, latitude, show.sunArcs, show.moonArcs],
  )
  const sky2d = useMemo(() => stripSky(scale, skyline), [scale, skyline])

  const perAltitude = pixelsPerAltitude(scale)
  const perBearing = pixelsPerBearing(scale)
  /** On the chart and above the ground. */
  const inView = ({ bearing, altitude }: SkyPoint) =>
    altitude <= scale.maxAltitude && altitude >= Math.max(scale.minAltitude, skyline ? skyline(bearing) : -Infinity)

  const showStars = show.stars && sky.darkness > 0
  const stars = showStars
    ? starsUp(sky)
        .filter(inView)
        .flatMap((placed) => stripPixels(placed, scale).map((pixel) => ({ ...placed, ...pixel })))
    : []

  const disc = (body: 'sun' | 'moon') => {
    const { bearing, apparentAltitude: altitude, semidiameter } = sky[body]
    const trueRadius = semidiameter * perAltitude
    // A degree of bearing covers less sky the higher it is, so the disc spans more of them.
    const trueAcross = (semidiameter * perBearing) / Math.max(0.05, Math.cos((altitude * Math.PI) / 180))
    const toScale = Math.min(trueRadius, trueAcross) >= minRadius
    return {
      pixels: stripPixels({ bearing, altitude }, scale, trueAcross),
      visible: inView({ bearing, altitude }),
      radius: toScale ? trueRadius : minRadius,
      across: toScale ? trueAcross : minRadius,
    }
  }
  const sunDisc = disc('sun')
  const moonDisc = disc('moon')

  // Labels by importance: the Sun and Moon, each arc where it leaves the top of the chart or turns, then stars.
  const labels: Label[] = []
  for (const [name, { pixels, visible, across }] of [
    ['Sun', sunDisc],
    ['Moon', moonDisc],
  ] as const)
    if (visible) for (const { x, y } of pixels) labels.push(markLabel(name + x, name, x, y, across + 4, scale))
  const lines = [...arcs.map(({ path }) => path), ...(show.dayPaths ? [sunPath, moonPath] : [])]
    .flat()
    .filter(inView)
    .flatMap((point) => stripPixels(point, scale))
  /** How much of the lines a label would cover, its own too. */
  const covered = ({ x, y, width, height }: LabelBox) =>
    lines.flat().filter((pixel) => pixel.x > x && pixel.x < x + width && pixel.y > y && pixel.y < y + height).length
  // A wide chart names both ends of an arc, a narrow one either.
  const wide = scale.width > 600
  for (const { id, path } of arcs) {
    const text = (wide ? ARC_LABEL : ARC_SHORT_LABEL)[id]
    const top = path.reduce((best, point) => (point.altitude > best.altitude ? point : best), path[0])
    if (inView(top)) {
      for (const [i, { x, y }] of stripPixels(top, scale).entries())
        labels.push(label(`${id}-top-${i}`, text, x, y - 5, 'middle', scale))
      continue
    }
    // Beside the line as it climbs or falls, at the height and on the side where it covers least of the others.
    const places: (Label & { cost: number })[] = []
    for (const drop of [0.04, 0.12, 0.2, 0.28, 0.36, 0.44, 0.52]) {
      const height = scale.maxAltitude - (scale.maxAltitude - scale.minAltitude) * drop
      path.forEach((point, i) => {
        const before = path[i - 1]
        if (!before || !inView(point) || before.altitude > height === point.altitude > height) return
        for (const { x, y } of stripPixels(point, scale))
          for (const side of ['end', 'start'] as const) {
            const place = label(
              wide ? `${id}-${point.altitude > before.altitude}` : id,
              text,
              x + (side === 'end' ? -5 : 5),
              y + 3,
              side,
              scale,
            )
            places.push({ ...place, cost: covered(place.box) })
          }
      })
    }
    // Better no name than one that seems to belong to another line: the switches are the key to them all.
    labels.push(...places.filter((place) => place.cost <= 3).sort((a, b) => a.cost - b.cost))
  }
  // Close over the ground is where the hills are named.
  const clear = 32 / perAltitude
  const named = stars
    .filter(({ star, bearing, altitude }) => star.name && altitude - (skyline?.(bearing) ?? -clear) >= clear)
    .slice(0, starNames)
  for (const { star, x, y } of named)
    labels.push(markLabel(`star-${star.hr}-${x.toFixed(0)}`, star.name!, x, y, starRadius(star.magnitude) + 3, scale))

  return (
    <g className={cn('fixed-palette pointer-events-none', className)} data-sky-overlay="">
      <clipPath id={clip}>
        <path d={sky2d} />
      </clipPath>
      <g clipPath={`url(#${clip})`} fill="none" strokeLinecap="round" strokeLinejoin="round">
        {stars.length > 0 && (
          <path
            d={dotsPath(stars.map(({ x, y, star }) => ({ x, y, r: starRadius(star.magnitude) })))}
            className="fill-foreground"
            opacity={0.35 + 0.55 * sky.darkness}
          />
        )}
        {arcs.map(({ id, body, path }) => (
          <path
            key={id}
            d={stripPath(path, scale)}
            className={body === 'sun' ? SUN_STROKE : MOON_STROKE}
            strokeWidth={ARC_WIDTH}
            strokeDasharray={arcIsDashed(id) ? ARC_DASH : undefined}
            strokeLinecap="butt"
            opacity={0.75}
          >
            <title>{ARC_LABEL[id]}</title>
          </path>
        ))}
        {show.dayPaths && (
          <>
            <path d={stripPath(moonPath, scale)} className={MOON_STROKE} strokeWidth={DAY_PATH_WIDTH} />
            <path d={stripPath(sunPath, scale)} className={SUN_STROKE} strokeWidth={DAY_PATH_WIDTH} />
          </>
        )}
        {moonDisc.pixels.map(({ x, y }) => (
          <SkyMoon
            key={x}
            x={x}
            y={y}
            radius={moonDisc.radius}
            stretch={moonDisc.across / moonDisc.radius}
            litFraction={sky.phase.litFraction}
            tilt={sky.moonTilt}
            className={MOON_STROKE}
          />
        ))}
        {sunDisc.pixels.map(({ x, y }) => (
          <ellipse
            key={x}
            cx={x}
            cy={y}
            rx={sunDisc.across}
            ry={sunDisc.radius}
            className={cn(SUN_FILL, SUN_STROKE)}
            strokeWidth={1.5}
          />
        ))}
      </g>
      <g fontSize={FONT} strokeWidth={3} strokeLinejoin="round" className={LABEL_CLASS}>
        {labelsThatFit(labels).map(({ key, text, x, y }) => (
          <text key={key} x={x} y={y}>
            {text}
          </text>
        ))}
      </g>
    </g>
  )
})
