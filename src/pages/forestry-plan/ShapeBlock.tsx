import { useState } from 'react'
import { CheckboxField } from '@/components/ui/form-field'
import { InfoTip } from '@/components/ui/info-tip'
import type { Shape } from '../block-planning/plan'
import type { BlockFacts } from './auto/facts'
import { CLOSED } from './auto/notes'
import { STEEP_PERCENT } from './auto/relief'
import { LEAST_OVERLAP_HA } from './auto/published'
import { Opens } from './Opens'
import { TakeOut } from './TakeOut'
import { ha, joined, sentence } from './wording'

/** Ground cut longer ago than this may be grown enough to log again. */
const SECOND_GROWTH = 60

type CutRow = {
  id: string
  name: string
  what: string
  ha: number
  shape?: Shape
  /** Ground an order closes to harvest. Where it lies is read when it is taken out. */
  instrument?: string
}

/** Ground a planner often draws out of a block, largest reasons first. Each is only ever offered. */
function groundToCut({ relief, stands, water, neighbours, ground }: BlockFacts): CutRow[] {
  const logged = (neighbours ?? []).filter((n) => n.inside && new Date().getFullYear() - n.year < SECOND_GROWTH)
  const closed = (ground?.instruments ?? []).flatMap(({ instrument, status, coveredHa }): CutRow[] => {
    const name = CLOSED[instrument as keyof typeof CLOSED]
    return name && status === 'read' && coveredHa >= LEAST_OVERLAP_HA
      ? [{ id: instrument, name: sentence(name), what: `the ${name}`, ha: coveredHa, instrument }]
      : []
  })
  const read = [
    ...logged.map((n) => ({
      id: `logged-${n.year}-${Math.round(n.ha * 100)}`,
      name: `Already logged in ${n.year}`,
      what: `the ground logged in ${n.year}`,
      ha: n.insideHa,
      shape: n.inside,
    })),
    {
      id: 'gullies',
      name: 'Gullies, to the top edge',
      what: 'the gullies',
      ha: relief?.gullyHa,
      shape: relief?.gullies,
    },
    {
      id: 'steep',
      name: `Steeper than ${STEEP_PERCENT}%`,
      what: 'the steep ground',
      ha: relief?.steepHa,
      shape: relief?.steep,
    },
    {
      id: 'reserve',
      name: 'Likely stream reserves',
      what: 'the stream reserves',
      ha: water?.reserveHa,
      shape: water?.reserve,
    },
    {
      id: 'leafy',
      name: 'Aspen, birch and cottonwood',
      what: 'the aspen and birch',
      ha: stands?.leafyHa,
      shape: stands?.leafy,
    },
    { id: 'wet', name: 'Wet ground', what: 'the wet ground', ha: stands?.wetHa, shape: stands?.wet },
  ].flatMap(({ ha: size = 0, shape, ...row }) =>
    shape && size >= LEAST_OVERLAP_HA ? [{ ...row, ha: size, shape: shape as Shape }] : [],
  )
  return [...closed, ...read]
}

/** The ground on this block worth drawing out, and what would be left without the parts chosen. */
export function ShapeBlock({
  facts,
  boundary,
  busy,
  cut,
}: {
  facts: BlockFacts
  boundary: Pick<Parameters<typeof TakeOut>[0], 'geometry' | 'hectares' | 'road' | 'followers'>
  busy: boolean
  cut: (what: string, geometry: Shape) => void
}) {
  const [chosen, setChosen] = useState<string[]>([])
  const rows = groundToCut(facts)
  const picked = rows.filter((r) => chosen.includes(r.id))
  const { relief, stands } = facts
  const inside = facts.water?.bodies.filter((b) => ['stream', 'river'].includes(b.kind) && (b.insideM ?? 0) >= 1) ?? []
  const streams = inside.length
  const unsized = inside.some((b) => !b.class || b.could?.length)
  const about = (
    <InfoTip label="About this ground">
      <span className="block">
        {!relief
          ? 'Ground heights could not be read, so steep ground and gullies are not known here.'
          : relief.lidar
            ? 'Slope and gullies are measured on NRCan’s 1 m LiDAR ground model.'
            : 'No 1 m LiDAR covers this block. Slope comes from ground heights about 20 m apart, so narrow gullies and short steep pitches do not show.'}
      </span>
      <span className="mt-1.5 block">
        {stands
          ? 'Aspen, birch, cottonwood and wet ground come from the forest inventory, where they lead a stand.'
          : 'The forest inventory has not been read for this block.'}
      </span>
    </InfoTip>
  )
  return (
    <section aria-label="Ground to draw out">
      <h2 className="text-lg font-semibold">Ground to draw out{about}</h2>
      {rows.length ? (
        <>
          <ul className="mt-1.5 grid gap-x-6 gap-y-1.5 sm:grid-cols-2">
            {rows.map((r) => (
              <li key={r.id}>
                <CheckboxField
                  label={`${r.name} · ${ha(r.ha)}`}
                  checked={chosen.includes(r.id)}
                  onCheckedChange={(on) => setChosen(on ? [...chosen, r.id] : chosen.filter((id) => id !== r.id))}
                />
              </li>
            ))}
          </ul>
          {picked.length > 0 && (
            <Opens label="See what is left" className="mt-3">
              {(close) => (
                <TakeOut
                  ids={picked.flatMap((r) => r.instrument ?? [])}
                  shapes={picked.flatMap((r) => r.shape ?? [])}
                  {...boundary}
                  busy={busy}
                  close={close}
                  use={(geometry) => {
                    close()
                    cut(joined(picked.map((r) => r.what)), geometry)
                  }}
                />
              )}
            </Opens>
          )}
        </>
      ) : (
        <p className="mt-1 text-sm text-muted-foreground">
          {!relief || !stands
            ? 'Nothing shows in what could be read.'
            : relief.lidar
              ? 'No gully, steep ground, stream reserve, logged ground, aspen or wet stand shows on this block.'
              : 'No stream reserve, logged ground, aspen or wet stand shows on this block.'}
        </p>
      )}
      {streams > 0 && (
        <p className="mt-1.5 text-sm">
          <span className="font-medium">
            {streams === 1 ? 'A mapped stream runs' : `${streams} mapped streams run`} into this block.
          </span>{' '}
          {unsized ? 'Measure the width in the field to know what it needs.' : 'See Water under Rules.'}
        </p>
      )}
      {relief && !relief.lidar && (
        <p className="mt-1.5 text-sm">
          <span className="font-medium">Gullies are not ruled out.</span> The ground heights here are about 20 m apart.
          Look for them on LiDAR or on the ground.
        </p>
      )}
    </section>
  )
}
