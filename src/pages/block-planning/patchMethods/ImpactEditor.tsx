import { LocateFixed } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SelectField } from '@/components/ui/form-field'
import { InlineAlert } from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { ToolSection } from '@/components/ui/tool-section'
import { blockFootprintId, footprintName } from '../plan'
import type { StepProps } from '../steps/types'
import type { PatchMethods } from './usePatchMethods'
import { scopeNotice } from './methods'
import { MethodResults } from './Results'
import { PatchEvolution } from './PatchEvolution'
import { HabitatReview } from './HabitatReview'
import { CanopyReview } from './CanopyReview'

/** A join this near its limit would not hold if either edge were mapped a few metres off. */
const CLOSE_CALL_M = 5

export function ImpactEditor({
  methods: m,
  inline,
  plan,
  selectBlock,
  setShown,
  edit,
}: StepProps & { methods: PatchMethods; inline: boolean }) {
  const { block, shown, entry, shape, link, answer, reference } = m
  if (!block || !shape || !entry)
    return <InlineAlert tone="info">Add a block in step 2 to measure its impact.</InlineAlert>
  const name = (id: string) => footprintName(plan, id)
  const warning = scopeNotice(m.options[m.base].scope, plan.area.district, shown.year)
  // Keep the fold mounted between worker results so importing habitat preserves the open controls.
  const detail = answer?.detail
  const age = entry.year === null ? null : shown.year - entry.year
  const active = age !== null && age >= reference.minAge && age <= reference.maxAge
  const id = blockFootprintId(block.id)
  return (
    <div data-testid="block-impact" className="min-w-0 text-xs">
      <ToolSection
        title="What does this block change?"
        defaultOpen
        help="Both sides use the same year and rules. The left omits only this block. All other scheduled cuts stay in place."
      >
        <SelectField
          label="Block to compare"
          value={block.id}
          onValueChange={(v) => {
            selectBlock(v)
            m.setJoin(0)
          }}
        >
          {plan.blocks.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </SelectField>
        <div className="my-2 flex items-center justify-between gap-2">
          <span>
            {shape.name} · {entry.year === null ? 'Uncut' : `Cut ${entry.year}`} · Viewing {shown.year}
          </span>
          <Button size="xs" variant="outline" onClick={m.focusBlock}>
            <LocateFixed />
            Locate
          </Button>
        </div>
        {!active && (
          <InlineAlert tone="info">
            {age === null
              ? 'This block is uncut in this schedule.'
              : age < 0
                ? 'Harvest is still in the future.'
                : `Age ${age} is outside the ${reference.minAge}–${reference.maxAge} window.`}{' '}
            Both runs contain the same openings.
          </InlineAlert>
        )}
        <SelectField
          label="Rules for both sides"
          value={String(m.base)}
          onValueChange={(v) => {
            m.setBase(Number(v))
            m.setJoin(0)
          }}
        >
          {m.options.map((p, i) => (
            <option key={i} value={String(i)}>
              {p.name}
            </option>
          ))}
        </SelectField>
        {warning && <InlineAlert tone="warning">{warning}</InlineAlert>}
        <SegmentedControl
          className="mt-2"
          label="Block impact map"
          size="sm"
          value={m.split ? 'split' : m.side}
          options={[
            { value: 'reference', label: 'Without' },
            { value: 'trial', label: 'With' },
            { value: 'split', label: 'Swipe' },
            { value: 'changes', label: 'Changed', disabled: !m.canShowChanges },
          ]}
          onChange={(v) => {
            m.setSwipe(v === 'split')
            if (v !== 'split') m.setView(v)
            if (v === 'changes' || (v !== 'trial' && m.illustration !== 'ground')) m.setIllustration('final')
          }}
        />
        {(m.split || m.side === 'changes') && (
          <p className="text-2xs text-muted-foreground">
            {m.split
              ? 'Drag the divider to compare the same location.'
              : 'Only previously young ground that changed class is coloured.'}
          </p>
        )}
        {m.failed && <InlineAlert tone="error">{m.failed}</InlineAlert>}
        {!answer && (
          <Button size="sm" onClick={m.runNow}>
            {m.running ? 'Cancel' : 'Run comparison'}
          </Button>
        )}
      </ToolSection>
      {inline && (
        <ToolSection title="Impact results" defaultOpen>
          <MethodResults methods={m} />
        </ToolSection>
      )}
      <ToolSection
        title="How the patch forms"
        defaultOpen
        summary={
          detail ? String(detail.links.length) + (detail.links.length === 1 ? ' merge group' : ' merge groups') : null
        }
      >
        <SegmentedControl
          label="Patch illustration"
          size="sm"
          value={m.illustration}
          options={[
            { value: 'openings', label: 'Openings' },
            { value: 'buffers', label: 'Buffers' },
            { value: 'final', label: 'Result' },
            { value: 'ground', label: 'Edges' },
          ]}
          onChange={(v) => {
            m.setIllustration(v)
            if (v !== 'ground') {
              m.setSwipe(false)
              m.setView('trial')
            }
          }}
        />
        {m.illustration === 'ground' ? (
          <HabitatReview methods={m} />
        ) : (
          detail && (
            <>
              {detail.members.map((p, i) => (
                <div className="rounded-md bg-muted/60 p-2 leading-relaxed" key={i}>
                  <div className="font-medium">
                    {p.outlineHa.toFixed(2)} ha outline · {p.youngHa.toFixed(2)} ha young
                  </div>
                  <p>
                    {Math.abs(p.outlineHa - p.youngHa).toFixed(2)} ha net difference. {p.countedHa.toFixed(2)} ha
                    counted {plan.area.unit ? 'inside the unit' : 'across the full patch'}.
                  </p>
                  <p className="max-h-20 overflow-auto text-muted-foreground">
                    {p.ids.length > 1 ? 'Openings joined as one patch: ' : 'One opening: '}
                    {p.ids.map(name).join(' · ')}
                  </p>
                </div>
              ))}
              {detail.shared.length > 0 && <p>Already connected at dissolve · {detail.shared.map(name).join(', ')}</p>}
              {detail.nearest && (
                <p>
                  Nearest opening · <strong className="whitespace-nowrap">{detail.nearest.gap.toFixed(1)} m</strong> ·{' '}
                  {detail.nearest.ids.map(name).join(', ')}
                </p>
              )}
              {!link ? (
                <p>
                  No buffer pass joined this block. Both neighbours must qualify for a pass.{' '}
                  {detail.nearest && <>The neighbouring dissolved shape is {detail.nearest.ha.toFixed(2)} ha.</>}
                </p>
              ) : (
                <>
                  <SelectField
                    label="Inspect a merge"
                    value={String(detail.links.indexOf(link))}
                    onValueChange={(v) => {
                      m.setJoin(Number(v))
                      m.setIllustration('buffers')
                      m.setSwipe(false)
                      m.setView('trial')
                    }}
                  >
                    {detail.links.map((l, i) => (
                      <option key={i} value={String(i)}>
                        Pass {l.stage} · group {i + 1} · {l.radius} m per side
                      </option>
                    ))}
                  </SelectField>
                  <p>
                    After buffering · {link.expandedHa.toFixed(2)} ha. After shrinking · {link.outlineHa.toFixed(2)} ha.
                    Maximum gap · {2 * link.radius} m.
                  </p>
                  <ul className="max-h-40 space-y-1 overflow-auto" data-testid="join-links">
                    {link.edges.map((edge, i) => (
                      <li key={i} className="border-t pt-1">
                        <strong>{edge.gap.toFixed(1)} m</strong>
                        {2 * link.radius - edge.gap < CLOSE_CALL_M && (
                          <span className="text-warning"> of {2 * link.radius} m, a close call</span>
                        )}{' '}
                        ·{' '}
                        {edge.a.includes(id) || edge.b.includes(id)
                          ? link.stage === 1
                            ? 'Block group'
                            : 'Merged group'
                          : 'Via neighbour'}
                        <br />
                        {edge.a.map(name).join(', ')} ↔ {edge.b.map(name).join(', ')}
                      </li>
                    ))}
                  </ul>
                  <p className="text-2xs text-muted-foreground">
                    Lines connect closest edges at this pass. Links show one path through each merge group.
                    {link.edges.some((edge) => 2 * link.radius - edge.gap < CLOSE_CALL_M) &&
                      ' A close call is within ' +
                        CLOSE_CALL_M +
                        ' m of not joining: less than a mapped edge is usually off by.'}
                  </p>
                </>
              )}
            </>
          )
        )}
      </ToolSection>
      <PatchEvolution methods={m} setShown={setShown} />
      <CanopyReview
        key={[block.id, shape.id, shown.schedule, entry.year, shown.year].join('/')}
        {...{ plan, edit, methods: m }}
      />
    </div>
  )
}
