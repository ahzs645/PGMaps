/** What an answer rests on, row by row, where a sentence cannot hold it. */
import { InfoTip } from '@/components/ui/info-tip'
import { HAZARD_GUIDE, levelText, type HazardForm } from '@/lib/forestry/fireHazard/form'
import { MODELLED_WIDTH_ATTRIBUTION } from '@/lib/watershed/modelledWidth'
import { ZONES, type WaterBody } from './auto/water'
import { bodyName, classText } from './waterAnswer'
import { ha, n1, sentence } from './wording'

const cell = 'border-b py-1.5 pr-3 text-left align-top last:pr-0'
const figure = cell + ' text-right tabular-nums whitespace-nowrap'

/** Each stream, wetland and lake with the strips its likely class keeps. */
export function WaterTable({ bodies }: { bodies: readonly WaterBody[] }) {
  return (
    <div className="mt-4 overflow-x-auto">
      <table className="w-full" aria-label="Streams, wetlands and lakes">
        <thead className="text-xs text-muted-foreground">
          <tr>
            <th className={cell + ' font-medium'}>Water</th>
            <th className={cell + ' font-medium'}>Class</th>
            <th className={figure + ' font-medium'}>On the block</th>
            <th className={figure + ' font-medium'}>
              Kept beside it
              <InfoTip label="About the strips kept">
                <span className="block">
                  Reserve, then management zone, in metres from each bank. Trees stay in a reserve. Your plan says how
                  much to leave in a management zone.
                </span>
                <span className="mt-1.5 block">{MODELLED_WIDTH_ATTRIBUTION}</span>
              </InfoTip>
            </th>
          </tr>
        </thead>
        <tbody>
          {bodies.map((b, i) => {
            const zone = b.class && ZONES[b.class]
            return (
              <tr key={i}>
                <td className={cell}>
                  {sentence(bodyName(b).replace(/^a /, ''))}
                  {b.widthM !== undefined && (
                    <span className="block text-xs text-muted-foreground">
                      {n1(b.widthM)} m wide, {b.field ? 'measured' : 'estimated'}
                    </span>
                  )}
                </td>
                <td className={cell}>{sentence(classText(b).replace(/^likely /, ''))}</td>
                <td className={figure}>
                  {b.insideM
                    ? Math.round(b.insideM).toLocaleString('en-CA') + ' m'
                    : b.insideHa
                      ? ha(b.insideHa)
                      : `${b.metres} m away`}
                </td>
                <td className={figure}>{zone ? `${zone.reserveM} + ${zone.managementM} m` : '–'}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

/** BC Timber Sales' fire hazard form with what maps can answer filled in. */
export function HazardTable({ form }: { form: HazardForm }) {
  return (
    <div className="mt-4 space-y-4">
      {[form.consequence, form.spread, form.fuel].map((part) => (
        <table key={part.title} className="w-full table-fixed" aria-label={part.title}>
          <colgroup>
            <col />
            <col className="w-[38%]" />
            <col className="w-[17%]" />
          </colgroup>
          <thead>
            <tr>
              <th className={cell + ' font-semibold'}>
                {part.title}
                {part === form.consequence && (
                  <InfoTip label="About this form">
                    Points are from{' '}
                    <a className="underline" href={HAZARD_GUIDE} target="_blank" rel="noreferrer">
                      BC Timber Sales’ Fire Hazard Assessment Guide
                    </a>
                    , May 2024. A range is what a row could still score.
                  </InfoTip>
                )}
              </th>
              <th className={figure + ' font-semibold'} colSpan={2}>
                {levelText(part)}
              </th>
            </tr>
          </thead>
          <tbody>
            {part.rows.map((r) => (
              <tr key={r.label}>
                <td className={cell}>{r.label}</td>
                <td className={cell + (r.value ? '' : ' text-muted-foreground')}>
                  {r.value ? sentence(r.value) : r.by === 'on site' ? 'Score on site' : 'Yours to score'}
                </td>
                <td className={figure}>{r.points ?? `${r.range[0]} to ${r.range[1]}`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ))}
    </div>
  )
}
