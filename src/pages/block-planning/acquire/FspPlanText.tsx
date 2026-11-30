import { lazy, Suspense, useEffect, useState } from 'react'
import { DisclosureCard } from '@/components/ui/disclosure'
import {
  fspPageUrl,
  fspProvisionFor,
  fspStatedText,
  fspUnitOf,
  parseFspText,
  type FspRevision,
  type FspText,
} from '@/lib/legal/fspText'
import { citedSource } from './channels'
import type { FspUnit } from './fsp'

const ProvisionLink = lazy(() =>
  import('../../legal-workbench/ProvisionPreview').then((m) => ({ default: m.ProvisionLink })),
)

/** The catalogued plan texts, loaded by plan only when the panel names that plan. */
const TEXTS = import.meta.glob<unknown>('../../../../packages/legal-rules/catalogue/fsp/*.json', { import: 'default' })
const loaderOf = (fspId: string) => Object.entries(TEXTS).find(([path]) => path.endsWith(`/bc.fsp.${fspId}.json`))?.[1]

const DATE_KINDS = { decision: 'decided', start: 'starts', approval: 'approval recorded' } as const

function dates(r: FspRevision) {
  return r.dates.map((d) => `${DATE_KINDS[d.kind]} ${d.value} (${d.source})`).join('; ')
}

/**
 * What a plan's catalogued text says, beside the units the layer maps over the block: its amendments
 * as the file dates them, and the provisions of a catalogued amendment for the block's units, each
 * quoted with its page. Which amendment the permit relied on stays the reviewer's statement below.
 */
export function FspPlanText({
  fspIds,
  units,
  stated,
}: {
  fspIds: string[]
  units: FspUnit[] | null
  stated?: { id: string; amendment?: string }
}) {
  const catalogued = fspIds.filter((id) => loaderOf(id))
  const [texts, setTexts] = useState<Record<string, FspText | string>>({})
  const wanted = catalogued.join(',')
  useEffect(() => {
    let live = true
    for (const id of wanted ? wanted.split(',') : [])
      loaderOf(id)!()
        .then((raw) => live && setTexts((t) => ({ ...t, [id]: parseFspText(raw) })))
        .catch((e: unknown) => live && setTexts((t) => ({ ...t, [id]: e instanceof Error ? e.message : 'Not read.' })))
    return () => {
      live = false
    }
  }, [wanted])
  if (!catalogued.length) return null
  return (
    <div className="space-y-1.5" data-testid="fsp-plan-text">
      <p className="font-medium">What the plan says</p>
      {catalogued.map((id) => {
        const t = texts[id]
        if (t === undefined) return <p key={id}>Loading FSP {id}…</p>
        if (typeof t === 'string')
          return (
            <p key={id} className="text-destructive">
              FSP {id}: {t}
            </p>
          )
        return <PlanText key={id} text={t} units={units} stated={stated?.id === id ? stated.amendment : undefined} />
      })}
    </div>
  )
}

function PlanText({ text, units, stated }: { text: FspText; units: FspUnit[] | null; stated?: string }) {
  const onBlock = [
    ...new Set(
      (units ?? [])
        .filter((u) => u.fspId === text.fspId && !u.sliver)
        .map((u) => fspUnitOf(text, u.fduId))
        .filter((n): n is number => n !== undefined),
    ),
  ].sort((a, b) => a - b)
  const said = fspStatedText(text, stated)
  const shownRevision =
    (said.state === 'catalogued' && text.revisions.find((r) => r.amendment === said.amendment)) ||
    [...text.revisions].reverse().find((r) => r.text === 'catalogued')
  const fppr = citedSource('bc.fppr')
  return (
    <DisclosureCard title={`FSP ${text.fspId}: ${text.title}`} defaultOpen>
      <ul className="space-y-0.5">
        {text.revisions.map((r) => (
          <li key={r.amendment}>
            Amendment {r.amendment}:{' '}
            {r.text === 'catalogued' ? (
              <a className="underline" href={r.document.url} target="_blank" rel="noreferrer">
                text catalogued
              </a>
            ) : (
              'text not catalogued'
            )}
            {r.dates.length ? ` · ${dates(r)}` : ''}
          </li>
        ))}
      </ul>
      <p className="text-muted-foreground" data-testid="fsp-plan-text-state">
        {said.state === 'unstated'
          ? 'No amendment is stated for this block, so the text below is the plan’s, not necessarily the one the permit relied on.'
          : said.state === 'catalogued'
            ? `You stated amendment ${said.amendment}: the text below is that amendment’s.`
            : said.state === 'not-catalogued'
              ? `You stated amendment ${said.amendment}, whose text is not catalogued here; the plan’s holder or the district holds it. The text below is another amendment’s and may differ.`
              : `The layer lists no amendment ${said.amendment} of this plan. Check the statement; the text below is another amendment’s.`}
      </p>
      {shownRevision?.text === 'catalogued' && (
        <>
          <p>
            Amendment {shownRevision.amendment}
            {onBlock.length
              ? `, for FDU ${onBlock.join(', ')} (where the layer maps the block): `
              : ', every unit (the layer maps none of this plan’s units over the block in the units read): '}
            {shownRevision.provisions.filter((p) => fspProvisionFor(p, onBlock)).length} provisions.
          </p>
          <ul className="space-y-2">
            {shownRevision.provisions
              .filter((p) => fspProvisionFor(p, onBlock))
              .map((p) => (
                <li key={p.id} className="space-y-0.5" data-testid={`fsp-provision-${p.id}`}>
                  <p>
                    <span className="font-medium">
                      {p.id === 'Approval' ? '' : '§'}
                      {p.id}
                    </span>{' '}
                    {p.heading} ·{' '}
                    <a
                      className="underline"
                      href={fspPageUrl(shownRevision.document, p.page)}
                      target="_blank"
                      rel="noreferrer"
                    >
                      PDF p. {p.page}
                    </a>
                    {p.implements && fppr && p.implements.source === 'bc.fppr' ? (
                      <>
                        {' · answers '}
                        <Suspense fallback={<span>FPPR {p.implements.provision}</span>}>
                          <ProvisionLink
                            citation={{
                              sourceUrl: fppr.url,
                              sourceTitle: fppr.title,
                              provision: p.implements.provision,
                            }}
                          />
                        </Suspense>
                      </>
                    ) : null}
                  </p>
                  {p.quotes.map((q) => (
                    <p key={q} className="border-l-2 pl-2 text-muted-foreground">
                      “{q}”
                    </p>
                  ))}
                </li>
              ))}
          </ul>
          <p className="text-2xs text-muted-foreground">
            Short quotes transcribed word for word from the published PDF, which is the authority. The plan’s text says
            what the plan requires of its holders; nothing here says which plan the permit relied on or that the block’s
            work followed it.
          </p>
        </>
      )}
    </DisclosureCard>
  )
}
