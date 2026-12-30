import { cssPictureColour } from '@/lib/theme/picture'
import { useMemo, type MouseEvent } from 'react'
import { FigureMenu } from '@/components/FigureMenu'
import * as plots from '@/lib/plotExport'
import { isWhole, routeLength } from './lines'
import type { TwinLine } from './model'
import { Section, Sources } from './parts'
import {
  buildingWords,
  busiest,
  byKilometre,
  countBetween,
  impactRadius,
  peopleWords,
  roughMetres,
  type Kilometre,
  type PeopleLine,
} from './people'
import { sources } from './sources'
import { useTwin } from './store'
import { usePeople } from './usePeople'

const km = (metres: number) => (metres / 1000).toFixed(1)
const number = (value: number) => Math.round(value).toLocaleString('en-CA')

/** Who is near a gas pipe if it breaks, at a place, along a stretch, or where one did. */
export function PeopleSection({
  line,
  from,
  to = from,
  broke = false,
}: {
  line: TwinLine
  /** Metres along the line; the same twice for one place. */
  from: number
  to?: number
  /** This is the break on record, so what was done that day stands beside the estimate. */
  broke?: boolean
}) {
  const { site, twin } = useTwin()
  const tags = twin.assets.find((item) => item.site === site.id && item.id === line.asset)?.tags ?? []
  const gas = tags.includes('Natural gas')
  const people = usePeople(gas)
  const data = people ? people.lines[line.id] : undefined
  const length = useMemo(() => routeLength(line), [line])
  const kilometres = useMemo(() => (data ? byKilometre(data, length) : []), [data, length])
  if (tags.includes('Crude oil'))
    return (
      <Section title="People near a rupture">
        <p>
          Not worked out for this line. The rule used on the gas lines is for natural gas, which burns where the pipe
          breaks. Crude oil runs downhill and along water, so who it reaches depends on the ground, not on the pressure.
        </p>
      </Section>
    )
  if (!gas || people === null) return null
  if (!people || !data)
    return (
      <Section title="People near a rupture">
        <p className="tw-empty">The counts did not load. Reload the page to try again.</p>
      </Section>
    )

  const here = countBetween(data, length, from, to)
  const reach = roughMetres(data.radiusM)
  const place = to - from < 1
  const whole = !place && isWhole(length, from, to)
  const most = busiest(kilometres)
  const mapped = new Date(`${people.mapped}-15T12:00Z`).toLocaleDateString('en-CA', { month: 'long', year: 'numeric' })
  return (
    <Section title="People near a rupture" detail={<span className="tw-prov">Derived</span>}>
      <p>
        If the pipe broke {place ? 'here' : whole ? 'anywhere along it' : 'on this stretch'} and the gas caught fire,
        people and buildings up to about {reach} m away would be at risk. That ground is shaded on the map.
      </p>
      <ul className="tw-readings is-plain">
        <li>
          <span>Buildings inside</span>
          <b>{here.buildings || 'None mapped'}</b>
          <small>
            {here.crowds.length
              ? `Among them: ${[...new Set(here.crowds)].map((kind) => `a ${kind}`).join(', ')}`
              : 'No school, hospital, care home, campground or place of worship is mapped inside'}
          </small>
        </li>
        <li>
          <span>People living inside</span>
          <b>{peopleWords(here.people)}</b>
          <small>Estimate from the {people.census} census, spread two ways</small>
        </li>
      </ul>
      {broke && <Record rings={people.rupture.rings} reach={reach} />}
      <Strip line={line} kilometres={kilometres} from={from} to={to} most={most} />
      <details className="tw-how">
        <summary>How this is worked out</summary>
        <Method data={data} reach={reach} mapped={mapped} census={people.census} />
      </details>
    </Section>
  )
}

const ringNames: Record<number, string> = {
  1000: "The operator's planning zone that day",
  2000: 'Moved out, by the report',
  3000: 'For comparison',
}
/** The day's record against the same estimate at wider rings. */
function Record({ rings, reach }: { rings: [number, number, number, number][]; reach: number }) {
  const shown = rings.filter(([metres]) => ringNames[metres])
  return (
    <>
      <p>
        That day about 125 people were moved out. The Transportation Safety Board says they were within 2 km, the wider
        ring on the map, and that nobody lived within 1&nbsp;km. It also puts 22 of their homes about 2.5&nbsp;km away.
        The same estimate, further out:
      </p>
      <ul className="tw-readings is-plain">
        {shown.map(([metres, buildings, home, area]) => (
          <li key={metres}>
            <span>Within {metres / 1000} km</span>
            <b>{peopleWords([Math.min(home, area), Math.max(home, area)])} people</b>
            <small>
              {ringNames[metres]}. {buildingWords(buildings)}
            </small>
          </li>
        ))}
      </ul>
      <p>
        The estimate reaches 125 only between 2 and 3 km, so take it as a rough size, not a count. The census and the
        buildings are also from later than 2018. The fire burned 5.2 ha, as much ground as a circle 130 m in radius. The
        rule gives {reach} m.
      </p>
    </>
  )
}

/** Mapped buildings in reach of each kilometre, under the same ruler as the line's own. */
function Strip({
  line,
  kilometres,
  from,
  to,
  most,
}: {
  line: TwinLine
  kilometres: Kilometre[]
  from: number
  to: number
  most: Kilometre | null
}) {
  const { go } = useTwin()
  const length = kilometres[kilometres.length - 1].to
  const open = (metres: number) => go({ page: 'control', pipe: `${line.id}:${(metres / 1000).toFixed(2)}` })
  const pick = (event: MouseEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect()
    const at = ((event.clientX - box.left) / box.width) * length
    const found = kilometres.find((item) => at >= item.from && at <= item.to)
    if (found) open((found.from + found.to) / 2)
  }
  const all = kilometres.reduce((sum, item) => sum + item.buildings, 0)
  // One or two buildings by kilometre would point at somebody's home.
  if (!most || all < 3)
    return (
      <p className="tw-legend">
        {all ? 'Fewer than three buildings are' : 'No building is'} mapped in reach of this line in all its {km(length)}{' '}
        km.
      </p>
    )
  const title = `Mapped buildings in reach of ${line.name}, by kilometre`
  const spot = to - from < 1
  const chosen = (item: Kilometre) => item.to > from && item.from <= to
  return (
    <>
      <FigureMenu
        build={() =>
          plots.bars(
            title,
            'Mapped buildings',
            kilometres.map((item) => item.from / 1000),
            [{ name: 'Mapped buildings', values: kilometres.map((item) => item.buildings) }],
          )
        }
      >
        <div className="tw-near">
          <b>Mapped buildings in reach, by kilometre</b>
          <svg
            role="img"
            aria-label={`${title}. Most at km ${km(most.from)} to ${km(most.to)}: ${most.buildings}`}
            height="46"
            onClick={pick}
          >
            <rect width="100%" height="46" fill="transparent" />
            {kilometres.map((item) => {
              const tall = item.buildings ? 3 + (item.buildings / most.buildings) * 41 : 1
              return (
                <rect
                  key={item.from}
                  x={`${((item.from / length) * 100).toFixed(2)}%`}
                  width={`${(((item.to - item.from) / length) * 100 * 0.82).toFixed(2)}%`}
                  y={46 - tall}
                  height={tall}
                  fill={cssPictureColour(chosen(item) ? '#8ce4ff' : '#8c9196')}
                >
                  <title>
                    km {km(item.from)} to {km(item.to)}: {buildingWords(item.buildings).toLowerCase()}
                  </title>
                </rect>
              )
            })}
            {spot && (
              <line
                x1={`${((from / length) * 100).toFixed(2)}%`}
                x2={`${((from / length) * 100).toFixed(2)}%`}
                y2="46"
                stroke={cssPictureColour('#8ce4ff')}
                strokeWidth="1.5"
              >
                <title>km {km(from)}, here</title>
              </line>
            )}
          </svg>
          <p>
            <span>km 0</span>
            {spot && <span className="tw-here">here, km {km(from)}</span>}
            <span>{km(length)}</span>
          </p>
        </div>
      </FigureMenu>
      <button type="button" className="tw-link tw-most" onClick={() => open((most.from + most.to) / 2)}>
        <span>
          Most at km {km(most.from)} to {km(most.to)}: {buildingWords(most.buildings).toLowerCase()},{' '}
          {peopleWords(most.people).toLowerCase()} people
        </span>
      </button>
    </>
  )
}

function Method({ data, reach, mapped, census }: { data: PeopleLine; reach: number; mapped: string; census: number }) {
  const inches = Math.round(data.diameterMm / 25.4)
  const ran = roughMetres(impactRadius(data.ranKpa, data.diameterMm))
  const north = inches === 36
  return (
    <>
      <p>
        The distance is the US potential impact radius for natural gas: 0.69 × √(pressure × diameter²), in feet, pounds
        per square inch and inches. This pipe is {inches} inches across and was approved for up to {number(data.maxKpa)}{' '}
        kPa, which gives {Math.round(data.radiusM)} m.{' '}
        {north
          ? `On the day it broke it ran at ${number(data.ranKpa)} kPa: about ${ran} m.`
          : `When this line broke near Hope in 2000 it ran at ${number(data.ranKpa)} kPa: about ${ran} m. A 36-inch line that is not drawn here follows the same route, and its circle would be about ${roughMetres(impactRadius(6453, 914.4))} m.`}
      </p>
      <p>
        It is a US rule for deciding where to inspect, not a Canadian requirement as far as was found: the Canada Energy
        Regulator&apos;s filing guide asks for an &quot;area of potential impact&quot; and gives no formula. The
        Canadian pipeline standard, CSA Z662, was not read. It is not a distance to evacuate to, and people further than{' '}
        {reach} m away can still be hurt.
      </p>
      <p>
        Buildings are those on OpenStreetMap in {mapped}, sheds included, and some are missing.{' '}
        {data.blocks > 0
          ? `In ${data.short} of the ${data.blocks} census blocks within 2 km that could be checked, the map has fewer buildings than the census has homes.`
          : 'The census blocks here are too large to check the map against.'}
      </p>
      <p>
        The {census} census counts people by block, and a block can cover 100 km². One estimate spreads each
        block&apos;s people evenly over its ground; the other gives each mapped building an average household. Drivers,
        campers and people at work are not counted. Nothing here points to a single home.
      </p>
      <Sources
        list={[
          sources.impactRadius,
          sources.impactArea,
          sources.tsbShelley,
          ...(north ? [] : [sources.tsbCoquihalla]),
          sources.census,
          sources.osm,
        ]}
      />
    </>
  )
}
