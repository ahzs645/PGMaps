import { Cylinder, UtilityPole, Waves, X } from 'lucide-react'
import { nearestOnLine } from '@pgmaps/geo-toolkit/calculations/corridor-geometry'
import { CrossingSection } from './CrossingSection'
import { crossingsOf, exposureOf, sharedGround } from './exposure'
import { LineScope } from './LineScope'
import { formatReading, reportDay } from './model'
import { Dot, Section, Sources, Stepper } from './parts'
import { PeopleSection } from './PeopleSection'
import { ruler } from './pipeLayers'
import { useTwin } from './store'

const icons = { river: Waves, power: UtilityPole, pipe: X }
const far = (metres: number) => (metres < 1000 ? `${Math.round(metres)} m` : `${(metres / 1000).toFixed(1)} km`)

/** One place on a pipeline: what the line is, what is known of the ground there, and what it meets on the way. */
export function PipePanel() {
  const { site, pipe, twin, go, live, time, items, checks } = useTwin()
  if (!pipe) return null
  const { line, along } = pipe
  const { length, at } = ruler(line)
  const km = along / 1000
  const point = at(along)
  const asset = twin.assets.find((item) => item.site === site.id && item.id === line.asset)
  const to = (metres: number, quiet = false) => go({ pipe: `${line.id}:${(metres / 1000).toFixed(2)}`, quiet })
  const count = Math.floor(length / 1000) + 1

  const river = Math.min(...site.river.map((path) => nearestOnLine(point, path).distance))
  const slope = site.slopes?.[line.id]?.reduce((a, b) => (Math.abs(b[0] - km) < Math.abs(a[0] - km) ? b : a))
  const threats = site.conditions
    .map((item) => live(item))
    .filter(({ condition, level }) =>
      exposureOf(site, condition, level, time, items).some(
        (part) => part.line === line.id && part.from <= along && part.to >= along,
      ),
    )
  const crossings = crossingsOf(site).filter((item) => item.line === line.id || item.otherLine === line.id)
  const near = crossings
    .map((item) => ({
      ...item,
      along: item.line === line.id ? item.along : nearestOnLine(item.point, line.path).along,
    }))
    .map((item) => ({
      ...item,
      other: item.line === line.id ? item.other : site.lines.find(({ id }) => id === item.line)!.name,
    }))
    .sort((a, b) => Math.abs(a.along - along) - Math.abs(b.along - along))
    .slice(0, 5)
    .sort((a, b) => a.along - b.along)
  const meeting = near.find((item) => item.kind === 'pipe' && Math.abs(item.along - along) < 60)
  const incidents = site.incidents
    .map((item) => ({ ...item, place: nearestOnLine(item.point, line.path) }))
    .filter((item) => item.place.distance < 400 && Math.abs(item.place.along - along) < 3000)
  // A stretch is measured along its first pipeline; from the second, look across to it.
  const shared = sharedGround(site).find((item) => {
    if (!item.lines.includes(line.id)) return false
    const first = site.lines.find(({ id }) => id === item.lines[0])!
    const on = first === line ? along : nearestOnLine(point, first.path).along
    return item.from <= on + 50 && item.to >= on - 50
  })
  const beside = shared && site.lines.find(({ id }) => shared.lines.includes(id) && id !== line.id)
  const owners = beside && [
    ...new Set(
      [line, beside].map(
        (item) => twin.assets.find((asset) => asset.site === site.id && asset.id === item.asset)?.operator ?? item.name,
      ),
    ),
  ]
  const depth = meeting && checks[meeting.id]?.cover[line.id]
  const facts: [string, string, string][] = [
    ['Place on the line', `km ${km.toFixed(1)} of ${(length / 1000).toFixed(1)}`, 'Mapped route'],
    ...(Number.isFinite(river) ? ([['To the river', far(river), 'Mapped route']] as [string, string, string][]) : []),
    ...(slope ? ([['Ground slope', `${slope[1].toFixed(0)}°`, 'Terrain tiles']] as [string, string, string][]) : []),
    ...(shared
      ? ([['Nearest other pipe', shared.closest ? far(shared.closest) : 'They cross', 'On this stretch']] as [
          string,
          string,
          string,
        ][])
      : []),
    [
      'Depth of cover',
      depth === undefined ? 'Not on record' : `${depth} m`,
      depth === undefined ? 'No public source' : 'Entered on this page',
    ],
  ]
  return (
    <>
      <Stepper
        noun="kilometre"
        label={`Kilometre ${Math.floor(km)} to ${Math.min(count, Math.floor(km) + 1)} of ${(length / 1000).toFixed(0)}`}
        icon={Cylinder}
        index={Math.min(count - 1, Math.floor(km))}
        count={count}
        onStep={(index) => to(index * 1000, true)}
        onClose={() => go({ pipe: null })}
      />
      <h2>{line.name}</h2>
      <p className="tw-place">
        {asset && asset.operator !== line.name ? `${asset.operator}, ` : ''}km {km.toFixed(1)}
      </p>
      {asset && (
        <p className="tw-chips">
          {asset.tags.map((tag) => (
            <span key={tag}>{tag}</span>
          ))}
        </p>
      )}
      <LineScope line={line} level="place" along={along} />
      {meeting && <CrossingSection key={meeting.id} crossing={crossings.find((item) => item.id === meeting.id)!} />}
      {!meeting && beside && shared && (
        <Section title="Two pipelines side by side" detail={shared.closest ? far(shared.closest) : 'They cross'}>
          <p>
            {shared.closest
              ? `${beside.name} runs ${far(shared.closest)} from ${line.name} at its closest on this stretch.`
              : `${beside.name} and ${line.name} cross on this stretch.`}{' '}
            The 30 m strips beside them overlap, so one dig or one slide here can reach both.
          </p>
          <p>
            {owners!.length > 1
              ? `Anyone digging needs consent from ${owners!.join(' and ')}, and both pipes located.`
              : 'Anyone digging needs both pipes located.'}
          </p>
        </Section>
      )}
      {threats.length > 0 && (
        <Section title="Threatens this place">
          <ul className="tw-list">
            {threats.map((item) => (
              <li key={item.condition.id}>
                <button type="button" onClick={() => go({ condition: item.condition.id })}>
                  <Dot level={item.level} />
                  <span>
                    <b>{item.condition.name}</b>
                    <small>
                      {formatReading(item.condition, item.value)} {item.condition.readingOf}
                    </small>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </Section>
      )}
      <PeopleSection line={line} from={along} />
      <Section title="What is known">
        <ul className="tw-readings is-plain">
          {facts.map(([name, value, from]) => (
            <li key={name}>
              <span>{name}</span>
              <b>{value}</b>
              <small>{from}</small>
            </li>
          ))}
        </ul>
      </Section>
      <Section title="Crossings" detail={`${crossings.length} on this line`}>
        <ul className="tw-list">
          {near.map((item) => {
            const Icon = icons[item.kind]
            return (
              <li key={item.id}>
                <button type="button" aria-pressed={Math.abs(item.along - along) < 60} onClick={() => to(item.along)}>
                  <Icon size={13} />
                  <span>
                    <b>
                      {item.kind === 'power' ? 'Under ' : 'Crosses '}
                      {item.other}
                    </b>
                    <small>km {(item.along / 1000).toFixed(1)}</small>
                  </span>
                  <span className="tw-right">
                    <small>{Math.abs(item.along - along) < 60 ? 'here' : far(Math.abs(item.along - along))}</small>
                  </span>
                </button>
              </li>
            )
          })}
          {!near.length && <li className="tw-empty">It crosses no other mapped line or river here.</li>}
        </ul>
        {!meeting && near.some((item) => item.kind === 'pipe') && (
          <p className="tw-legend">
            Open a pipe crossing to see what one event there would reach, and which pipe is on top.
          </p>
        )}
      </Section>
      {incidents.length > 0 && (
        <Section title="Incident reports within 3 km">
          <ul className="tw-readings is-plain">
            {incidents.map((item) => (
              <li key={item.id}>
                <span>{item.id}</span>
                <b>km {(item.place.along / 1000).toFixed(1)}</b>
                <small>{reportDay(item.reported)}</small>
              </li>
            ))}
          </ul>
        </Section>
      )}
      <p className="tw-legend">
        The real pipe is buried. It stands on supports here so that its route, its crossings and the part under threat
        can be seen.
      </p>
      {asset && <Sources list={[asset.source]} />}
    </>
  )
}
