import { useMemo } from 'react'
import { Cylinder, UtilityPole, Waves, X } from 'lucide-react'
import { nearestOnLine, stationAlong } from '@pgmaps/geo-toolkit/calculations/corridor-geometry'
import { crossingsOf, drawnRoute, exposureOf, sharedGround } from './exposure'
import { LineScope } from './LineScope'
import { isWhole, nextStretch, routeLength, stretchCode } from './lines'
import { formatReading, reportDay } from './model'
import { Dot, Drill, Section, Sources, Stepper } from './parts'
import { PeopleSection } from './PeopleSection'
import { useTwin } from './store'

const icons = { river: Waves, power: UtilityPole, pipe: X }
const far = (metres: number) => (metres < 1000 ? `${Math.round(metres)} m` : `${(metres / 1000).toFixed(1)} km`)
type Fact = [name: string, value: string, from: string]

/** Part of a line, or all of one: what threatens it, what is known of it and what it meets. */
export function StretchPanel() {
  const { site, stretch, twin, go, live, time, items } = useTwin()
  const found = useMemo(() => {
    if (!stretch) return null
    const { line, from, to } = stretch
    const route = drawnRoute(line)
    const inside = (along: number) => along >= from && along <= to
    const points = Array.from({ length: Math.ceil((to - from) / 200) + 1 }, (_, i) =>
      stationAlong(route, Math.min(to, from + i * 200)),
    )
    const river = Math.min(
      ...site.river.flatMap((path) => points.map(({ point }) => nearestOnLine(point, path).distance)),
    )
    const steepest = (site.slopes?.[line.id] ?? [])
      .filter(([km]) => inside(km * 1000))
      .reduce<{
        km: number
        slope: number
      } | null>((a, [km, slope]) => (a && a.slope >= slope ? a : { km, slope }), null)
    const towers = line.supports?.route.filter(({ metres }) => inside(metres)) ?? []
    const spans = towers.flatMap(({ span, metres }) => (span && metres + span <= to ? [span] : []))
    const shared = sharedGround(site)
      .filter((item) => item.lines[0] === line.id)
      .reduce((sum, item) => sum + Math.max(0, Math.min(to, item.to) - Math.max(from, item.from)), 0)
    const crossings = crossingsOf(site)
      .flatMap((item) => {
        const own = item.line === line.id
        if (!own && item.otherLine !== line.id) return []
        return [
          {
            ...item,
            here: own ? item.along : nearestOnLine(item.point, route).along,
            words: own
              ? `${item.kind === 'power' ? 'Under' : 'Crosses'} ${item.other}`
              : `${line.kind === 'power' ? 'Over' : 'Crosses'} ${site.lines.find(({ id }) => id === item.line)!.name}`,
          },
        ]
      })
      .filter((item) => inside(item.here))
      .sort((a, b) => a.here - b.here)
    const incidents = site.incidents
      .map((item) => ({ ...item, place: nearestOnLine(item.point, route) }))
      .filter((item) => item.place.distance < 400 && inside(item.place.along))
    const facts: Fact[] = [
      ['Length', far(to - from), 'Mapped route'],
      ...(towers.length
        ? ([
            ['Towers', String(towers.length), line.supports!.known(towers.length > 1 ? 1 : 0).place],
            ...(spans.length ? [['Longest span', `${Math.max(...spans).toFixed(0)} m`, 'Tower to tower']] : []),
          ] as Fact[])
        : []),
      ...(Number.isFinite(river)
        ? ([['River at its nearest', river < 60 ? 'Crosses it' : far(river), 'Mapped route']] as Fact[])
        : []),
      ...(steepest
        ? ([
            ['Steepest ground', `${steepest.slope.toFixed(0)}° at km ${steepest.km.toFixed(1)}`, 'Terrain tiles'],
          ] as Fact[])
        : []),
      ...(shared > 0 ? ([['Beside another pipe', far(shared), 'Under 60 m apart']] as Fact[]) : []),
    ]
    return { facts, crossings, incidents }
  }, [site, stretch])
  if (!stretch || !found) return null
  const { line, from, to } = stretch
  const length = routeLength(line)
  const size = to - from
  const whole = isWhole(length, from, to)
  const asset = twin.assets.find((item) => item.site === site.id && item.id === line.asset)
  const threats = site.conditions
    .map((item) => live(item))
    .flatMap((item) => {
      const parts = exposureOf(site, item.condition, item.level, time, items).filter(
        (part) => part.line === line.id && part.to > from && part.from < to,
      )
      const metres = parts.reduce((sum, part) => sum + Math.min(to, part.to) - Math.max(from, part.from), 0)
      return parts.length ? [{ ...item, metres }] : []
    })
    .sort((a, b) => Number(b.level === 'high') - Number(a.level === 'high') || b.metres - a.metres)
  // Where it is does not come out even for a stretch set by hand: only the ends have to be right.
  const [atStart, atEnd] = [from < 25, to > length - 25]
  const count = Math.max(whole ? 1 : atStart || atEnd ? 2 : 3, Math.ceil(length / size - 0.01))
  const index = atStart ? 0 : atEnd ? count - 1 : Math.min(count - 2, Math.max(1, Math.round(from / size)))
  const Icon = line.kind === 'power' ? UtilityPole : Cylinder
  return (
    <>
      <Stepper
        noun="stretch"
        plural="stretches"
        icon={Icon}
        label={whole ? 'Whole line' : `${far(size)} of ${far(length)}`}
        index={index}
        count={count}
        onStep={(next) =>
          go({ stretch: stretchCode(line.id, ...nextStretch(length, from, to, next > index ? 1 : -1)), quiet: true })
        }
        onClose={() => go({ stretch: null, line: line.id })}
      />
      <h2>{line.name}</h2>
      <p className="tw-place">
        {asset && asset.operator !== line.name ? `${asset.operator}, ` : ''}
        {whole ? `all ${far(length)} in this area` : `km ${(from / 1000).toFixed(1)} to ${(to / 1000).toFixed(1)}`}
      </p>
      <LineScope line={line} level={whole ? 'line' : 'stretch'} part={[from, to]} />
      <Section title={whole ? 'Threatens this line' : 'Threatens this stretch'} detail={String(threats.length)}>
        <ul className="tw-list">
          {threats.map((item) => (
            <li key={item.condition.id}>
              <button type="button" onClick={() => go({ condition: item.condition.id })}>
                <Dot level={item.level} />
                <span>
                  <b>
                    {item.condition.name} <Drill condition={item.condition} />
                  </b>
                  <small>
                    {formatReading(item.condition, item.value)} {item.condition.readingOf}
                  </small>
                </span>
                <span className="tw-right">
                  <small>{far(item.metres)} of it</small>
                </span>
              </button>
            </li>
          ))}
          {!threats.length && <li className="tw-empty">Nothing reaches medium or high risk here at this hour.</li>}
        </ul>
      </Section>
      <PeopleSection line={line} from={from} to={to} />
      <Section title="What is known">
        <ul className="tw-readings is-plain">
          {found.facts.map(([name, value, source]) => (
            <li key={name}>
              <span>{name}</span>
              <b>{value}</b>
              <small>{source}</small>
            </li>
          ))}
        </ul>
      </Section>
      {found.crossings.length > 0 && (
        <Section title="Crossings" detail={String(found.crossings.length)}>
          <ul className="tw-list">
            {found.crossings.map((item) => {
              const Mark = icons[item.kind]
              return (
                <li key={item.id}>
                  <button type="button" onClick={() => go({ pipe: `${item.line}:${(item.along / 1000).toFixed(2)}` })}>
                    <Mark size={13} />
                    <span>
                      <b>{item.words}</b>
                    </span>
                    <span className="tw-right">
                      <small>km {(item.here / 1000).toFixed(1)}</small>
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        </Section>
      )}
      {found.incidents.length > 0 && (
        <Section title="Incident reports" detail="within 400 m">
          <ul className="tw-readings is-plain">
            {found.incidents.map((item) => (
              <li key={item.id}>
                <span>{item.id}</span>
                <b>km {(item.place.along / 1000).toFixed(1)}</b>
                <small>{reportDay(item.reported)}</small>
              </li>
            ))}
          </ul>
        </Section>
      )}
      <p className="tw-legend tw-desk">Hold Shift and click the line on the map to stretch or shorten this to there.</p>
      {asset && <Sources list={[asset.source]} />}
    </>
  )
}
