/** The photos that show a spot, set round it as they stand: which sides it was taken from, and which are missing. */
import { useMemo, useRef } from 'react'
import { Compass, X } from 'lucide-react'
import { SpotCrop } from '@/components/photo-matching/SpotCrop'
import { Button } from '@/components/ui/button'
import { SidebarSection } from '@/components/ui/map-panels'
import { useElementSize } from '@/hooks/useElementSize'
import { compass, compassOf } from '../library'
import type { Found } from '../PhotoModel'
import type { AskedSpot } from '../sight'
import { bearingFrom, SIDES, sidesOf } from './spotSides'

const PICTURE = { width: 46, height: 36 }
const RAD = Math.PI / 180
/** More dots than these hide each other. */
const MOST_DOTS = 200

export function SpotCompass({
  spot,
  found: { sightings, waits },
  urls,
  open,
  onOpen,
  onClose,
}: {
  /** None until something was clicked. */
  spot?: AskedSpot
  found: Found
  urls: ReadonlyMap<string, string>
  open?: string
  onOpen: (id: string) => void
  onClose: () => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const { width } = useElementSize(box, { box: 'content' })
  const side = Math.min(width, 340)
  const sides = useMemo(() => (spot ? sidesOf(spot, sightings) : []), [spot, sightings])
  const rim = side / 2 - PICTURE.width / 2 - 2
  const dial = rim - PICTURE.width / 2 - 6
  const farthest = Math.max(4, ...sightings.map(({ far }) => far))
  const place = (bearing: number, out: number) => ({
    x: side / 2 + Math.sin(bearing * RAD) * out,
    y: side / 2 - Math.cos(bearing * RAD) * out,
  })
  const could = sides.filter(({ behind }) => !behind)
  const seen = could.filter((one) => one.sightings.length)
  const missing = could.filter((one) => !one.sightings.length)
  return (
    <SidebarSection title="Compass of a spot" icon={Compass} className="space-y-2">
      <div className="flex items-start justify-between gap-2">
        <p role="status" className="text-xs">
          {!spot
            ? 'Click a door, a sign or anything else in the photo or the model.'
            : (waits ??
              (sightings.length
                ? `${sightings.length} ${sightings.length === 1 ? 'photo shows' : 'photos show'} it, from ${seen.length} of the ${could.length} sides it can be seen from.`
                : 'No placed photo shows it.'))}
        </p>
        <Button size="icon-xs" variant="ghost" aria-label="Close the compass" onClick={onClose}>
          <X />
        </Button>
      </div>
      <div ref={box}>
        {spot && !!sightings.length && side > 0 && (
          <div className="relative mx-auto" style={{ width: side, height: side }}>
            <svg aria-hidden className="absolute inset-0 size-full">
              {sides.map(({ bearing, behind, sightings: some }) => {
                const [a, b] = [-0.5, 0.5].map((half) => place(bearing + (half * 360) / SIDES, dial))
                return (
                  <path
                    key={bearing}
                    d={`M${side / 2} ${side / 2}L${a.x} ${a.y}A${dial} ${dial} 0 0 1 ${b.x} ${b.y}Z`}
                    className={some.length ? 'fill-primary/10' : behind ? 'fill-muted' : 'fill-transparent'}
                    stroke="currentColor"
                    strokeOpacity={0.15}
                  />
                )
              })}
              {sightings.slice(0, MOST_DOTS).map((one) => {
                // Nearer ones have more of the dial, as most stand near.
                const { x, y } = place(
                  bearingFrom(spot, one),
                  8 + ((dial - 14) * Math.log1p(one.far)) / Math.log1p(farthest),
                )
                return (
                  <circle
                    key={one.photo.id}
                    cx={x}
                    cy={y}
                    r={one.photo.id === open ? 5.5 : 3.5}
                    fill={one.photo.id === open ? '#f47230' : '#257de0'}
                    className="stroke-background"
                    strokeWidth={1.5}
                  />
                )
              })}
              <circle cx={side / 2} cy={side / 2} r={5} fill="#d946ef" stroke="white" strokeWidth={1.5} />
              {(['N', 'E', 'S', 'W'] as const).map((name, i) => {
                const { x, y } = place(i * 90, dial - 9)
                return (
                  <text
                    key={name}
                    x={x}
                    y={y}
                    textAnchor="middle"
                    dominantBaseline="central"
                    className="fill-muted-foreground text-2xs"
                  >
                    {name}
                  </text>
                )
              })}
            </svg>
            {sides.map(({ bearing, behind, sightings: some }) => {
              const { x, y } = place(bearing, rim)
              const best = some[0]
              const url = best && urls.get(best.photo.id)
              const from = `from the ${compass[compassOf(bearing)]}`
              const style = { left: x, top: y }
              return best ? (
                <button
                  key={bearing}
                  type="button"
                  title={`${some.length} ${from}, the clearest from ${Math.round(best.far)} m`}
                  aria-label={`Open the clearest of ${some.length} ${from}, ${Math.round(best.far)} metres away`}
                  className={`absolute -translate-x-1/2 -translate-y-1/2 rounded ring-offset-1 ring-offset-background hover:ring-2 hover:ring-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${some.some(({ photo }) => photo.id === open) ? 'ring-2 ring-primary' : ''}`}
                  style={style}
                  onClick={() => {
                    // Again goes on to the next one from that side.
                    const now = some.findIndex(({ photo }) => photo.id === open)
                    onOpen(some[(now + 1) % some.length].photo.id)
                  }}
                >
                  <SpotCrop
                    box={PICTURE}
                    width={best.photo.width ?? 3}
                    height={best.photo.height ?? 4}
                    x={best.x}
                    y={best.y}
                    share={Math.min(1, Math.max(0.2, 5 * best.metre))}
                  >
                    {url && <img src={url} alt="" loading="lazy" className="block size-full" />}
                  </SpotCrop>
                  {some.length > 1 && (
                    <span className="absolute -bottom-1 -right-1 rounded-full bg-background px-1 text-2xs tabular-nums text-foreground shadow-sm">
                      {some.length}
                    </span>
                  )}
                </button>
              ) : (
                !behind && (
                  <span
                    key={bearing}
                    title={`No photo ${from}`}
                    className="absolute -translate-x-1/2 -translate-y-1/2 rounded border border-dashed border-muted-foreground/50"
                    style={{ ...style, ...PICTURE }}
                  />
                )
              )
            })}
          </div>
        )}
      </div>
      {spot && !waits && !!sightings.length && (
        <p className="text-xs text-muted-foreground">
          {missing.length
            ? `Missing: ${[...new Set(missing.map(({ bearing }) => compass[compassOf(bearing)]))].join(', ')}. `
            : 'Every side has a photo. '}
          Dots nearer the middle were taken from closer by.
        </p>
      )}
    </SidebarSection>
  )
}
