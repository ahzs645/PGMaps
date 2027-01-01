import { InfoTip } from '@/components/ui/info-tip'
import { useState } from 'react'
import { Download, Plus } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { MarkedBar } from '@/components/ui/marked-bar'
import { PanelDialog } from '@/components/ui/dialog-shell'
import { ConfirmRemoveButton } from '@/components/ui/confirm-remove'
import { CheckboxField, FORM_ROW_INPUT_CLASS, FormField, SelectField } from '@/components/ui/form-field'
import { downloadBlob, downloadText, zipBlob } from '@/lib/download'
import { useMyDefaults } from '@/lib/forestry/myDefaults/web'
import {
  addSale,
  groupByLicence,
  licensedBlocks,
  offerLabel,
  quarterLabel,
  QUARTERS,
  fiscalLabel,
  removeSale,
  setBlockSale,
  updateSale,
  type Quarter,
} from '../../block-planning/sales'
import type { Plan } from '../../block-planning/plan'
import type { Given } from '../answers'
import { TONES, VERDICTS } from '../rulings'
import type { Note } from '../selection'
import { salesCsv, salesShapefile } from './files'
import { blocksOf, fiscalTotals, m3, saleRows, undatedText, yearText, type SaleRow } from './saleFacts'

type Change = (edit: (plan: Plan) => Plan) => Promise<void>
const plural = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`

function Files({ rows, schedule, stem }: { rows: SaleRow[]; schedule: string; stem: string }) {
  const name = stem.replace(/[^a-z0-9_-]+/gi, '-').slice(0, 60)
  if (!rows.some((r) => r.blocks.length)) return null
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => downloadText(salesCsv(rows, schedule), name + '.csv')}>
        <Download className="size-4" aria-hidden="true" />
        Table (CSV)
      </Button>
      <Button
        size="sm"
        variant="outline"
        onClick={() => {
          const files = Object.entries(salesShapefile(rows, name)).map(([file, data]) => ({ name: file, data }))
          void zipBlob(files).then((zip) => downloadBlob(zip, name + '.zip'))
        }}
      >
        <Download className="size-4" aria-hidden="true" />
        Map (shapefile)
      </Button>
    </>
  )
}

/** One sale opened: its name, offer date and blocks, and what is left before it is offered. */
function Sale({
  row,
  plan,
  schedule,
  choose,
  busy,
  change,
}: {
  row: SaleRow
  plan: Plan
  schedule: string
  choose: (blockId: string) => void
  busy: boolean
  change: Change
}) {
  const { sale, blocks, open, warnings, uncut, unmeasured } = row
  const [name, setName] = useState(sale.name)
  const [quarter, setQuarter] = useState<Quarter>(sale.offer?.quarter ?? 'Q1')
  const taken = plan.sales?.some((s) => s.id !== sale.id && s.name.toLowerCase() === name.trim().toLowerCase())
  const first = plan.area.startYear
  const fiscals = [...new Set([...Array.from({ length: 11 }, (_, i) => first + i), sale.offer?.fiscal ?? first])].sort()
  const rename = () => {
    if (name.trim() && !taken && name.trim() !== sale.name) void change((p) => updateSale(p, sale.id, { name }))
  }
  return (
    <div className="grid gap-6 text-sm md:grid-cols-2">
      <div className="min-w-0 space-y-3">
        <FormField label="Licence or working name" error={taken ? 'Another sale has this name.' : undefined}>
          <input
            className={FORM_ROW_INPUT_CLASS}
            value={name}
            maxLength={200}
            onChange={(e) => setName(e.target.value)}
            onBlur={rename}
            onKeyDown={(e) => e.key === 'Enter' && rename()}
          />
        </FormField>
        <div className="grid grid-cols-2 gap-3">
          <SelectField
            className={FORM_ROW_INPUT_CLASS}
            label="Offer in fiscal year"
            value={sale.offer ? String(sale.offer.fiscal) : ''}
            disabled={busy}
            onValueChange={(v) =>
              void change((p) => updateSale(p, sale.id, { offer: v ? { fiscal: Number(v), quarter } : null }))
            }
          >
            <option value="">Not set</option>
            {fiscals.map((f) => (
              <option key={f} value={f}>
                {fiscalLabel(f)}
              </option>
            ))}
          </SelectField>
          <SelectField
            className={FORM_ROW_INPUT_CLASS}
            label="Quarter"
            value={quarter}
            disabled={busy || !sale.offer}
            onValueChange={(v) => {
              setQuarter(v as Quarter)
              void change((p) =>
                updateSale(p, sale.id, { offer: { fiscal: sale.offer!.fiscal, quarter: v as Quarter } }),
              )
            }}
          >
            {QUARTERS.map((q) => (
              <option key={q} value={q}>
                {quarterLabel(q)}
              </option>
            ))}
          </SelectField>
        </div>
        <fieldset>
          <legend className="text-xs font-medium">Blocks in this sale</legend>
          <div className="mt-1 max-h-48 space-y-1 overflow-y-auto">
            {plan.blocks.map((b) => {
              const other = b.sale !== sale.id && plan.sales?.find((s) => s.id === b.sale)
              return (
                <CheckboxField
                  key={b.id}
                  label={b.name + (other ? ` · now in ${other.name}` : '')}
                  checked={b.sale === sale.id}
                  disabled={busy}
                  onCheckedChange={(on) => void change((p) => setBlockSale(p, [b.id], on ? sale.id : undefined))}
                />
              )
            })}
          </div>
        </fieldset>
      </div>
      <div className="min-w-0 space-y-3">
        <h3 className="font-semibold">Before you offer it</h3>
        {warnings.map((w) => (
          <p key={w} className="text-warning">
            {w}
          </p>
        ))}
        {open.length > 0 && (
          <ul className="space-y-1.5">
            {open.map((o) => (
              <li key={o.topic}>
                <span className="font-medium">{o.label}</span>
                {o.short.length > 0 && (
                  <span className="text-danger"> · does not meet: {blocksOf(o.short, blocks.length)}</span>
                )}
                {o.settle.length > 0 && (
                  <span className="text-muted-foreground"> · to settle: {blocksOf(o.settle, blocks.length)}</span>
                )}
              </li>
            ))}
          </ul>
        )}
        {!open.length && blocks.length > 0 && <p>Every block meets every rule checked here.</p>}
        {blocks.length > 0 && (
          <div className="flex flex-wrap gap-x-3 gap-y-1">
            {blocks.map((b) => (
              <button
                key={b.id}
                type="button"
                className="font-medium text-primary underline"
                aria-label={`Work on ${b.name}`}
                onClick={() => choose(b.id)}
              >
                {b.name}
              </button>
            ))}
          </div>
        )}
        <p className="text-xs text-muted-foreground">
          {blocks.length > 0 &&
            `If these blocks finish in the same year, April to March, leave ${(row.hectares * 0.07).toFixed(1)} ha of wildlife trees across them (7%). `}
          {unmeasured.length > 0 && `No volume yet for ${unmeasured.join(', ')}. `}
          {uncut.length > 0 && `Not cut in ${schedule}, so left out: ${uncut.join(', ')}. `}
          Volume is an inventory estimate, not a cruise.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Files rows={[row]} schedule={schedule} stem={sale.name} />
          <ConfirmRemoveButton
            label={`Remove ${sale.name}`}
            question={`Remove timber sale ${sale.name}?`}
            detail="Its blocks stay in the plan."
            disabled={busy}
            onConfirm={() => void change((p) => removeSale(p, sale.id))}
          >
            Remove sale
          </ConfirmRemoveButton>
        </div>
      </div>
    </div>
  )
}

/** The plan's blocks as the timber sales they will be offered in, and each fiscal year's total. */
export default function Sales({
  plan,
  rows: checks,
  answers,
  scheduleId,
  blockId,
  choose,
  busy,
  change,
}: {
  plan: Plan
  rows: Note[]
  answers: ReadonlyMap<string, Given[]>
  scheduleId: string
  blockId: string
  choose: (blockId: string) => void
  busy: boolean
  change: Change
}) {
  const { offerTarget } = useMyDefaults()
  const [opened, setOpened] = useState<string>()
  const schedule = plan.schedules.find((s) => s.id === scheduleId)!
  const rows = saleRows(plan, scheduleId, checks, answers)
  const shown = rows.find((r) => r.sale.id === opened)
  const totals = fiscalTotals(rows)
  const loose = plan.blocks.filter((b) => !b.sale)
  const numbered = licensedBlocks(plan)
  const numbers = [...new Set(numbered.map((b) => b.licence))]
  const add = () => {
    // The working block starts the sale, unless it is already in one.
    const next = addSale(plan, loose.some((b) => b.id === blockId) ? [blockId] : [])
    setOpened(next.id)
    void change((p) => addSale(p, loose.some((b) => b.id === blockId) ? [blockId] : []).plan)
  }
  return (
    <section aria-label="Timber sales" className="text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center text-lg font-semibold">
          <span>Timber sales · {schedule.name}</span>
          <InfoTip label="About these volumes">
            Volumes are estimates from the inventory, not a cruise. They cover whole blocks, closed ground included. A
            fiscal year runs from April to March. The line on a bar is your target.
          </InfoTip>
        </h2>
        <Button size="sm" variant="outline" disabled={busy} onClick={add}>
          <Plus className="size-4" aria-hidden="true" />
          New sale
        </Button>
      </div>
      {!rows.length && (
        <p className="mt-1 text-muted-foreground">
          Group blocks you will offer under one licence to see the sale’s volume and what is left before you offer it.
        </p>
      )}
      {numbered.length > 0 && (
        <p className="mt-2">
          {plural(numbered.length, 'block')} came with a licence number ({numbers.slice(0, 4).join(', ')}
          {numbers.length > 4 && ` and ${numbers.length - 4} more`}).{' '}
          <button
            type="button"
            className="font-medium text-primary underline"
            disabled={busy}
            onClick={() => void change((p) => groupByLicence(p))}
          >
            Group into sales by licence
          </button>
        </p>
      )}
      {rows.length > 0 && (
        <div className="relative mt-2 overflow-x-auto">
          <table className="w-full whitespace-nowrap">
            <thead>
              <tr className="text-left text-xs text-muted-foreground">
                <th className="py-1.5 pr-3 font-medium">Sale</th>
                <th className="hidden px-2 text-right font-medium sm:table-cell">Blocks</th>
                <th className="hidden px-2 text-right font-medium sm:table-cell">Gross ha</th>
                <th className="px-2 text-right font-medium">Volume m³</th>
                <th className="hidden px-2 font-medium sm:table-cell">Harvest</th>
                <th className="px-2 font-medium">Offer</th>
                <th className="px-2 font-medium">Rules</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.map((row) => {
                const { sale, blocks, verdict } = row
                return (
                  <tr key={sale.id}>
                    <th scope="row" className="py-1.5 pr-3 text-left font-medium">
                      <button
                        type="button"
                        className="text-primary underline"
                        aria-haspopup="dialog"
                        onClick={() => setOpened(sale.id)}
                      >
                        {sale.name}
                      </button>
                    </th>
                    <td className="hidden px-2 text-right tabular-nums sm:table-cell">{blocks.length}</td>
                    <td className="hidden px-2 text-right tabular-nums sm:table-cell">{row.hectares.toFixed(1)}</td>
                    <td className="px-2 text-right tabular-nums">
                      {m3(row.volume, row.unmeasured.length, blocks.length)}
                    </td>
                    <td className="hidden whitespace-nowrap px-2 sm:table-cell">{row.years}</td>
                    <td className="whitespace-nowrap px-2">{sale.offer ? offerLabel(sale.offer) : 'Not set'}</td>
                    <td className="whitespace-nowrap px-2">
                      <Badge tone={TONES[verdict]}>{VERDICTS[verdict]}</Badge>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      {totals.length > 0 && (
        <ul aria-label="Offered each fiscal year" className="mt-3 space-y-2">
          {totals.map((t) => (
            <li
              key={t.fiscal}
              className="grid items-center gap-x-3 gap-y-0.5 sm:grid-cols-[4.5rem_10rem_minmax(0,1fr)]"
            >
              <span className="font-medium">{fiscalLabel(t.fiscal)}</span>
              <MarkedBar
                value={t.blocks && t.unmeasured === t.blocks ? null : t.volume}
                max={Math.max(offerTarget ?? 0, ...totals.map((o) => o.volume)) * 1.05}
                mark={offerTarget}
                className="order-last sm:order-none"
              />
              <span>{yearText(t, offerTarget)}</span>
            </li>
          ))}
          {undatedText(rows) && <li className="text-muted-foreground">{undatedText(rows)}</li>}
        </ul>
      )}
      {rows.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {rows.length > 1 && <Files rows={rows} schedule={schedule.name} stem="timber-sales" />}
          {loose.length > 0 && (
            <p className="text-muted-foreground">
              In no sale: {loose.length > 8 ? plural(loose.length, 'block') : loose.map((b) => b.name).join(', ')}
            </p>
          )}
        </div>
      )}
      {shown && (
        <PanelDialog title={`Timber sale ${shown.sale.name}`} size="xl" onClose={() => setOpened(undefined)}>
          <Sale
            key={shown.sale.id}
            row={shown}
            plan={plan}
            schedule={schedule.name}
            choose={(id) => {
              setOpened(undefined)
              choose(id)
            }}
            busy={busy}
            change={change}
          />
        </PanelDialog>
      )}
    </section>
  )
}
