/**
 * The whole sky as a disc: the zenith in the middle, north at the top, the skyline as the ring round the edge.
 * It needs no skyline (a level horizon stands in) and fits a phone. Pointing at or touching it names what is
 * nearest.
 */
import { useMemo, useRef, useState, type PointerEvent } from 'react'
import { bodyPath, declinationPath } from '@pgmaps/geo-toolkit/calculations/ancient-sky'
import { cardinalDirection } from '@pgmaps/geo-toolkit/calculations/bearings'
import { useElementSize } from '@/hooks/useElementSize'
import { cn } from '@/lib/utils'
import {
  domeGround,
  domePath,
  domePixel,
  domeScale,
  domeTurn,
  dotsPath,
  labelsThatFit,
  labelWidth,
  starRadius,
  type DomeScale,
} from './skyGeometry'
import { SkyMoon } from './SkyMoon'
import {
  ARC_LABEL,
  arcIsDashed,
  DEFAULT_SKY_SHOW,
  discView,
  shownArcs,
  starsUp,
  type SkyShow,
  type SkyState,
  type Skyline,
} from './skyState'
import { ARC_DASH, ARC_WIDTH, DAY_PATH_WIDTH, MOON_STROKE_ON_DOME, SUN_FILL, SUN_STROKE } from './skyStyle'

export interface SkyDomeProps {
  sky: SkyState
  show?: Partial<SkyShow>
  skyline?: Skyline
  /** `map` (the default) puts east on the right, as on the map beside it; `overhead` on the left, as in a star chart. */
  view?: DomeScale['view']
  /** How many of the brightest named stars are labelled. */
  starNames?: number
  className?: string
}

const FONT = 11
/** Room round the rim for the compass letters. */
const MARGIN = 18
const DISC_RADIUS = 6
/** How near the pointer must come to a mark to name it. */
const REACH = 24
const COMPASS = [
  ['N', 0],
  ['NE', 45],
  ['E', 90],
  ['SE', 135],
  ['S', 180],
  ['SW', 225],
  ['W', 270],
  ['NW', 315],
] as const

const NIGHT = [11, 21, 38]
const DAY = [27, 52, 84]
/** Dark at every hour, so the marks keep their contrast; only the depth of the blue follows the Sun. */
const skyColour = (darkness: number) =>
  `rgb(${NIGHT.map((night, i) => Math.round(DAY[i] + (night - DAY[i]) * darkness)).join(' ')})`

const placeWords = (altitude: number, bearing: number) =>
  `${Math.abs(altitude).toFixed(1)}° ${altitude < 0 ? 'below the level horizon' : 'up'}, bearing ${bearing.toFixed(1)}° ${cardinalDirection(bearing)}`

export function SkyDome({ sky, show: chosen, skyline, view = 'map', starNames = 10, className }: SkyDomeProps) {
  const frame = useRef<HTMLDivElement>(null)
  const { width } = useElementSize(frame, { initial: { width: 360, height: 360 } })
  const [pointed, setPointed] = useState<string | null>(null)
  const show = { ...DEFAULT_SKY_SHOW, ...chosen }
  const { observer, dayStart, moment, darkness } = sky

  const scale = useMemo(() => domeScale(width, MARGIN, view), [width, view])
  const centre = width / 2
  const sunPath = useMemo(() => bodyPath('sun', dayStart, observer), [dayStart, observer])
  const moonPath = useMemo(() => bodyPath('moon', dayStart, observer), [dayStart, observer])
  const arcs = shownArcs(moment.year, show)
  const ground = useMemo(() => domeGround(scale, skyline), [scale, skyline])

  const night = (chosen?.stars ?? DEFAULT_SKY_SHOW.stars) && darkness > 0
  const stars = useMemo(
    () =>
      night
        ? starsUp(sky)
            .filter(({ altitude, bearing }) => altitude > (skyline ? skyline(bearing) : 0))
            .map((placed) => ({ ...placed, ...domePixel(placed, scale) }))
        : [],
    [night, sky, skyline, scale],
  )

  const discs = (['sun', 'moon'] as const).map((body) => {
    const { bearing, apparentAltitude: altitude } = sky[body]
    const hidden = discView(sky[body], skyline) === 'hidden'
    return { body, bearing, altitude, hidden, ...domePixel({ bearing, altitude }, scale) }
  })
  const [sun, moon] = discs

  const moonWords = `${sky.phase.name.toLowerCase()}, ${Math.round(sky.phase.litFraction * 100)}% lit`
  const discWords = discs.map(({ body, altitude, bearing, hidden }) => {
    const name = body === 'sun' ? 'Sun' : 'Moon'
    const detail = `${placeWords(altitude, bearing)}${hidden && altitude > 0 ? ', behind the ground' : ''}`
    return { body, name, detail: body === 'moon' ? `${detail}; ${moonWords}` : detail }
  })

  const point = (event: PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect()
    const x = event.clientX - box.left
    const y = event.clientY - box.top
    let nearest = REACH
    let words: string | null = null
    const consider = (mark: { x: number; y: number }, text: () => string, lead = 0) => {
      const away = Math.hypot(mark.x - x, mark.y - y) - lead
      if (away < nearest) {
        nearest = away
        words = text()
      }
    }
    for (const { star, altitude, bearing, ...pixel } of stars)
      consider(
        pixel,
        () => `${star.name ?? `Star of magnitude ${star.magnitude.toFixed(1)}`}: ${placeWords(altitude, bearing)}`,
      )
    discs.forEach((disc, i) => {
      if (!disc.hidden) consider(disc, () => `${discWords[i].name}: ${discWords[i].detail}`, DISC_RADIUS)
    })
    setPointed(words)
  }

  const labels = labelsThatFit(
    [
      ...discs
        .filter(({ hidden }) => !hidden)
        .map(({ body, x, y }) => ({ text: body === 'sun' ? 'Sun' : 'Moon', x, y, offset: DISC_RADIUS + 4 })),
      ...stars
        .filter(({ star }) => star.name)
        .slice(0, starNames)
        .map(({ star, x, y }) => ({ text: star.name!, x, y, offset: starRadius(star.magnitude) + 3 })),
    ].map(({ text, x, y, offset }) => {
      const across = labelWidth(text, FONT)
      // Towards the middle, where there is room, so no name runs over the rim.
      const left = x > centre ? x - offset - across : x + offset
      return {
        key: text,
        text,
        x: left,
        y: y + 4,
        box: { x: left - 2, y: y - FONT + 4, width: across + 4, height: FONT + 3 },
      }
    }),
  )

  return (
    <figure className={cn('mx-auto w-full min-w-0 max-w-lg space-y-2', className)}>
      <div ref={frame} className="aspect-square w-full" data-sky-dome="">
        <svg
          width={width}
          height={width}
          viewBox={`0 0 ${width} ${width}`}
          className="fixed-palette block touch-pan-y select-none"
          role="img"
          aria-label={`The whole sky. ${discWords.map(({ name, detail }) => `${name} ${detail}`).join('. ')}.`}
          onPointerMove={point}
          onPointerDown={point}
          onPointerLeave={() => setPointed(null)}
        >
          <circle cx={centre} cy={centre} r={scale.rim} fill={skyColour(darkness)} />
          <g fill="none" stroke="rgb(255 255 255 / 0.16)" strokeWidth={1}>
            {[30, 60].map((altitude) => (
              <circle key={altitude} cx={centre} cy={centre} r={(scale.radius * (90 - altitude)) / 90} />
            ))}
            <path
              d={`M${centre},${centre - scale.radius}V${centre + scale.radius}M${centre - scale.radius},${centre}H${centre + scale.radius}`}
            />
          </g>
          {stars.length > 0 && (
            <path
              d={dotsPath(stars.map(({ x, y, star }) => ({ x, y, r: starRadius(star.magnitude) })))}
              fill="white"
              opacity={0.25 + 0.7 * darkness}
            />
          )}
          <g fill="none" strokeLinejoin="round">
            {arcs.map(({ id, body, declination, parallax }) => (
              <path
                key={id}
                d={domePath(declinationPath(declination, observer.latitude, { parallax }), scale)}
                className={body === 'sun' ? SUN_STROKE : MOON_STROKE_ON_DOME}
                strokeWidth={ARC_WIDTH}
                strokeDasharray={arcIsDashed(id) ? ARC_DASH : undefined}
              >
                <title>{ARC_LABEL[id]}</title>
              </path>
            ))}
            {show.dayPaths && (
              <>
                <path d={domePath(moonPath, scale)} className={MOON_STROKE_ON_DOME} strokeWidth={DAY_PATH_WIDTH} />
                <path d={domePath(sunPath, scale)} className={SUN_STROKE} strokeWidth={DAY_PATH_WIDTH} />
              </>
            )}
          </g>
          {moon.altitude > -1 && (
            <SkyMoon
              x={moon.x}
              y={moon.y}
              radius={DISC_RADIUS}
              litFraction={sky.phase.litFraction}
              tilt={domeTurn(moon.bearing, sky.moonTilt, view)}
              className={MOON_STROKE_ON_DOME}
            />
          )}
          {sun.altitude > -1 && (
            <circle cx={sun.x} cy={sun.y} r={DISC_RADIUS} className={cn(SUN_FILL, SUN_STROKE)} strokeWidth={1.5} />
          )}
          <path d={ground} fillRule="evenodd" fill="#2c3a30" stroke="#93a897" strokeWidth={1} />
          {/* On the side away from the Sun's and Moon's paths. */}
          <g fontSize={FONT - 1} fill="rgb(255 255 255 / 0.7)" textAnchor="middle">
            {[30, 60].map((altitude) => {
              const up = (scale.radius * (90 - altitude)) / 90
              return (
                <text key={altitude} x={centre} y={observer.latitude >= 0 ? centre - up + 12 : centre + up - 4}>
                  {altitude}°
                </text>
              )
            })}
          </g>
          <g fontSize={FONT} fill="white" stroke={skyColour(darkness)} strokeWidth={3} strokeLinejoin="round">
            {labels.map(({ text, x, y }) => (
              <text key={text} x={x} y={y} className="[paint-order:stroke]">
                {text}
              </text>
            ))}
          </g>
          <g fontSize={FONT} textAnchor="middle" dominantBaseline="central">
            {COMPASS.map(([name, bearing]) => {
              const across = Math.sin((bearing * Math.PI) / 180) * (view === 'map' ? 1 : -1)
              const r = scale.rim + 10
              return (
                <text
                  key={name}
                  x={centre + r * across}
                  y={centre - r * Math.cos((bearing * Math.PI) / 180)}
                  className={name.length === 1 ? 'fill-foreground font-semibold' : 'fill-muted-foreground'}
                >
                  {name}
                </text>
              )
            })}
          </g>
        </svg>
      </div>
      <figcaption className="space-y-0.5 text-xs text-muted-foreground">
        <p className="min-h-8 text-foreground" aria-live="off">
          {pointed ?? 'Point at or touch the sky to name what is there.'}
        </p>
        {discWords.map(({ body, name, detail }) => (
          <p key={body}>
            <span className="font-medium text-foreground">{name}</span> {detail}.
          </p>
        ))}
        <p>
          Zenith in the middle,{' '}
          {view === 'map'
            ? 'laid out like the map with east on the right'
            : 'as seen lying on your back with east on the left'}
          . The Sun and Moon are drawn larger than life.
        </p>
      </figcaption>
    </figure>
  )
}
