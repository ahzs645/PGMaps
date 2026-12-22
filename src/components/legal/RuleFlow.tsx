import { useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { useElementSize } from '@/hooks/useElementSize'
import { downloadText } from '@/lib/download'
import { drawFlow, makeFlow, toMermaid, type RuleFinding } from '../../../packages/legal-rules/engine/flow'
import type { FactSet, Pack } from '../../../packages/legal-rules/src/contract'

/** Narrower than this, the tree's columns no longer read; the route taken is listed instead. */
const FLOW_TREE_MIN_PX = 560

export default function RuleFlow({
  pack,
  rule,
  finding,
  facts,
  date,
  exportable = false,
}: {
  pack: Pack
  rule: Pack['rules'][number]
  finding: RuleFinding
  facts: FactSet
  date: string
  /** Offers the chart as Mermaid text, for whoever maintains the rules. */
  exportable?: boolean
}) {
  const host = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const { width } = useElementSize(box)
  const [open, setOpen] = useState(false)
  const [wholeTree, setWholeTree] = useState(false)
  const [selected, setSelected] = useState('when')
  const narrow = width > 0 && width < FLOW_TREE_MIN_PX
  const treeShown = !narrow || wholeTree
  const nodes = useMemo(
    () => (open ? makeFlow(pack, rule, finding, facts, date) : []),
    [open, pack, rule, finding, facts, date],
  )
  useEffect(() => {
    if (open && treeShown && host.current) drawFlow(host.current, nodes, (n) => setSelected(n.id))
  }, [nodes, open, treeShown])
  const detail = nodes.find((n) => n.id === selected)
  const route = nodes.filter((n) => n.active)
  return (
    <div className="my-2" ref={box}>
      <Button size="sm" variant="outline" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? 'Hide rule flowchart' : 'Show rule flowchart'}
      </Button>
      {open && (
        <div className="mt-2 space-y-2">
          {narrow && !wholeTree ? (
            <ol aria-label="Route taken" className="space-y-1.5" data-testid="rule-flow-route">
              {route.map((n) => (
                <li key={n.id}>
                  <button
                    type="button"
                    aria-pressed={n.id === selected}
                    onClick={() => setSelected(n.id)}
                    className={
                      'w-full rounded-md border px-3 py-2 text-left text-sm ' +
                      (n.id === selected ? 'border-primary bg-muted' : 'bg-card')
                    }
                  >
                    <span className="block font-medium">{n.title}</span>
                    <span className="block text-xs text-muted-foreground">{n.detail}</span>
                  </button>
                </li>
              ))}
            </ol>
          ) : (
            <div className="overflow-x-auto">
              <div ref={host} className="min-w-[515px] max-w-4xl text-slate-900 [&_svg]:w-full [&_g]:cursor-pointer" />
            </div>
          )}
          {narrow && (
            <Button size="sm" variant="ghost" aria-expanded={wholeTree} onClick={() => setWholeTree(!wholeTree)}>
              {wholeTree ? 'Show the route taken' : 'Show the whole tree'}
            </Button>
          )}
          {detail && (
            <section aria-live="polite" className="rounded border p-3 text-sm">
              <strong>
                {detail.title} · {detail.active ? 'Active route' : 'Alternative'}
              </strong>
              <p>{detail.detail}</p>
              {detail.lines.map((line, i) => (
                <p key={i} className="mt-1">
                  Alternative {line.group} · {line.label} · {line.actual} · test {line.comparison} · {line.truth}
                  {line.difference === null ? '' : ' · measured minus threshold ' + line.difference}
                  <br />
                  {line.evidence}
                </p>
              ))}
            </section>
          )}
          {exportable && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => downloadText(toMermaid(nodes), rule.id + '.mmd', 'text/plain')}
            >
              Export Mermaid flowchart
            </Button>
          )}
        </div>
      )}
    </div>
  )
}
