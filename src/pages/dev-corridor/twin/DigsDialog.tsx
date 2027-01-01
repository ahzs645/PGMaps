import { cssPictureColour } from '@/lib/theme/picture'
import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { PanelDialog } from '@/components/ui/dialog-shell'
import { digOf, landWords, type Dig } from './land'
import { Sources } from './parts'
import { sources } from './sources'
import { useTwin } from './store'

const day = (date: string) =>
  new Date(`${date}T12:00:00`).toLocaleDateString('en-CA', { day: 'numeric', month: 'short', year: 'numeric' })
const list = (words: readonly string[]) => (words.length ? words.join('. ') : 'Not reported')

/** Side on, one metre the same both ways and in every column: the pipe under its cover, and the dig as deep as reported. */
function DigSection({ dig, wide, deep }: { dig: Dig; wide: number; deep: number }) {
  const scale = 7
  const [left, sky] = [3, 3]
  const x = (metres: number) => (left + metres) * scale
  const y = (metres: number) => (sky + metres) * scale
  const pipe = dig.diameterMm / 1000
  return (
    <svg
      viewBox={`0 0 ${x(wide + 3)} ${y(deep)}`}
      role="img"
      aria-label={`Dig ${dig.depthM} m deep, ${dig.distanceM} m from a pipe under ${dig.coverM} m of ground`}
    >
      <rect x={0} y={y(0)} width={x(wide + 3)} height={y(deep)} fill="hsl(var(--muted))" />
      <path
        d={`M0 ${y(0)}H${x(dig.distanceM)}V${y(dig.depthM)}H${x(dig.distanceM + 2)}V${y(0)}H${x(wide + 3)}`}
        fill="none"
        stroke="hsl(var(--muted-foreground))"
      />
      <rect
        x={x(dig.distanceM)}
        y={y(0) - 1}
        width={2 * scale}
        height={dig.depthM * scale}
        fill="hsl(var(--background))"
      />
      <circle cx={x(0)} cy={y(dig.coverM + pipe / 2)} r={(pipe / 2) * scale} fill={cssPictureColour('#ffc4d8')} />
      <line x1={x(0)} x2={x(dig.distanceM)} y1={y(-0.6)} y2={y(-0.6)} stroke={cssPictureColour('#8ce4ff')} />
      <text x={x(dig.distanceM / 2)} y={y(-0.9)} textAnchor="middle">
        {dig.distanceM} m
      </text>
    </svg>
  )
}
/** A reported answer, marked where it is the one the rules do not want. */
const Answer = ({ value, wrong = 'No' }: { value: string; wrong?: string }) => (
  <span data-answer={value === wrong ? 'wrong' : ['Yes', 'No'].includes(value) ? undefined : 'unknown'}>
    {['Yes', 'No'].includes(value) ? value : 'Not stated'}
  </span>
)

/** The digging reports in columns, so what differed between them can be read across. */
export function DigsDialog() {
  const { twin, setDialog, go, conditions, condition } = useTwin()
  const close = () => setDialog(null)
  const { digs } = twin
  const wide = Math.max(...digs.map((dig) => dig.distanceM))
  const deep = Math.max(...digs.map((dig) => dig.coverM + dig.diameterMm / 1000)) + 0.6
  const rows: { name: string; note?: string; cell: (dig: Dig) => ReactNode }[] = [
    { name: 'From the side', note: 'to scale', cell: (dig) => <DigSection dig={dig} wide={wide} deep={deep} /> },
    { name: 'Work', cell: (dig) => dig.work },
    { name: 'Distance and depth', cell: (dig) => `${dig.distanceM} m away, ${dig.depthM} m deep` },
    {
      name: 'Pipe',
      cell: (dig) => `${dig.diameterMm} mm under ${dig.coverM} m of ground, ${dig.product.toLowerCase()}`,
    },
    { name: 'Written consent first', cell: (dig) => <Answer value={dig.consent} /> },
    { name: 'Locate asked for', cell: (dig) => <Answer value={dig.locate} /> },
    { name: 'Pipe located', cell: (dig) => <Answer value={dig.located} /> },
    { name: 'Ground over it removed', cell: (dig) => <Answer value={dig.coverRemoved} wrong="Yes" /> },
    { name: 'Found by', cell: (dig) => dig.foundBy },
    { name: 'Cause given', cell: (dig) => dig.cause },
    { name: 'Done after', cell: (dig) => list(dig.after) },
    {
      name: 'Land it could be on',
      cell: (dig) => {
        const [plan] = dig.plans
        return `${landWords(dig)}${plan ? `. Right-of-way plan ${plan.plan}` : ''}`
      },
    },
  ]
  return (
    <PanelDialog
      open
      onOpenChange={(open) => !open && close()}
      title="Digs side by side"
      subtitle="Three reports of digging near a pipe without what the rules ask for"
      size="xl"
    >
      <div className="tw-method tw-digs">
        <div className="tw-digscroll" tabIndex={0} role="region" aria-label="Comparison of digs">
          <table>
            <thead>
              <tr>
                <th scope="col">Report</th>
                {digs.map((dig) => {
                  const item = conditions.find((entry) => digOf([dig], entry))
                  return (
                    <th key={dig.id} scope="col" aria-current={item && item === condition ? 'true' : undefined}>
                      <b>{dig.id}</b>
                      <small>
                        Westcoast {dig.pipeline}, {day(dig.submitted)}
                      </small>
                      {!item && <small>Report only, no replay here</small>}
                      {item && (
                        <Button
                          size="xs"
                          variant="outline"
                          onClick={() => {
                            close()
                            go({ page: 'control', condition: item.id, asset: null })
                          }}
                        >
                          Show on the map
                        </Button>
                      )}
                    </th>
                  )
                })}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.name}>
                  <th scope="row">
                    {row.name}
                    {row.note && <small>{row.note}</small>}
                  </th>
                  {digs.map((dig) => (
                    <td key={dig.id}>{row.cell(dig)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="tw-muted">
          Distances, depths and answers are as each company reported them. A dig here is anything that disturbs the
          ground within 30 m of the pipe. Land is worked out from the public parcel map: a report's position is good to
          about 1 km.
        </p>
        <Sources list={[sources.contraventions, sources.parcels]} />
      </div>
    </PanelDialog>
  )
}
