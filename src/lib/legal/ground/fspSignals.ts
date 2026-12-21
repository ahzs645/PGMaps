/**
 * What a catalogued forest stewardship plan (`catalogue/fsp/`) says for the units a ground read maps
 * over a shape, offered beside the FPPR exceptions that rest on a plan's result or strategy: §12.4
 * (the landscape-level objective of FPPR s. 9) and §12.5 (the stand-level objective of s. 9.1). A
 * provision is offered only where the plan's text says it answers that section (`implements`).
 *
 * Evidence only, as `groundSignals` is: offered once the reviewer has chosen the exception, added on
 * their click, and never a sign that the exception applies. Where a plan's units lie says nothing of
 * which plan or amendment a permit relied on, and a strategy that adopts FPPR ss. 64 and 65 is quoted
 * as the plan prints it. DOM- and network-free.
 */
import type { Pack } from '../../../../packages/legal-rules/src/contract'
import { fspProvisionFor, fspRevisionName, fspUnitLabel, fspUnitOf, type FspText } from '../fspText'
import type { ExceptionSignal } from '../review/reviewCase'
import { mappedFspAmendment, shareText, type FspUnit } from './fspUnits'

/** The FPPR exceptions a plan's result or strategy answers, by the section the plan's provision names. */
export const FSP_CLAIMS = [
  { provision: /^12\.4\b/, implements: 's. 9', objective: 'landscape-level biodiversity (FPPR s. 9)' },
  { provision: /^12\.5\b/, implements: 's. 9.1', objective: 'stand-level biodiversity (FPPR s. 9.1)' },
] as const

const FPPR = 'bc.fppr'

/** The signals the plans mapped over a shape give the exceptions of the releases in `packs`. */
export function fspSignals(
  units: readonly FspUnit[] | null,
  texts: readonly FspText[],
  packs: readonly Pack[],
  readOn?: string,
  stated?: { id: string; amendment?: string },
): ExceptionSignal[] {
  if (!units?.length || !texts.length) return []
  // One target per rule and exception, whatever releases of the FPPR the review holds.
  const targets = new Map<
    string,
    { rule: string; exception: string; row?: string; claim: (typeof FSP_CLAIMS)[number] }
  >()
  for (const pack of packs.filter((p) => p.id === FPPR))
    for (const rule of pack.rules)
      for (const x of rule.exceptions ?? []) {
        const claim = FSP_CLAIMS.find((c) => c.provision.test(x.provision))
        if (!claim || targets.has(`${rule.id}#${x.id}`)) continue
        const row = x.evidence?.find((e) => /result or strategy/.test(e)) ?? x.evidence?.[0]
        targets.set(`${rule.id}#${x.id}`, { rule: rule.id, exception: x.id, ...(row ? { row } : {}), claim })
      }
  if (!targets.size) return []
  const out: ExceptionSignal[] = []
  for (const u of units) {
    if (u.sliver || (u.status !== 'APPROVED' && u.status !== 'PREVIOUS')) continue
    const mapped = mappedFspAmendment(units, u.fspId)
    if (stated && (stated.id !== u.fspId || (stated.amendment && stated.amendment !== mapped?.number))) continue
    const text = texts.find((t) => t.fspId === u.fspId)
    const n = text ? fspUnitOf(text, u.fduId) : undefined
    if (!text || n === undefined) continue
    const where =
      u.overlapHa === undefined
        ? 'lies under the shape'
        : `covers ${u.overlapHa.toFixed(1)} ha of the shape` +
          (u.sharePercent === undefined ? '' : ` (${shareText(u.sharePercent)})`)
    const read = readOn ? ` on the ground read of ${readOn}` : ''
    for (const r of text.revisions) {
      if (r.text !== 'catalogued') continue
      // A holder's separately numbered consolidation carries its own explicit label.
      if (!r.label && String(r.amendment) !== mapped?.number) continue
      for (const t of targets.values()) {
        const provisions = r.provisions.filter(
          (p) =>
            p.implements?.source === FPPR && p.implements.provision === t.claim.implements && fspProvisionFor(p, [n]),
        )
        if (!provisions.length) continue
        const quoted = provisions
          .map((p) => `${p.id} (PDF p. ${p.page}): ${p.quotes.map((q) => `“${q}”`).join(' … ')}`)
          .join('; ')
        out.push({
          pack: FPPR,
          rule: t.rule,
          exception: t.exception,
          evidenceOnly: true,
          ...(t.row ? { row: t.row } : {}),
          record: `FSP ${text.fspId}, ${fspRevisionName(r)}, ${provisions.map((p) => p.id).join(', ')}`,
          ...(readOn ? { date: readOn } : {}),
          text:
            `FSP ${text.fspId}’s ${fspUnitLabel(text, n)} ${where}${read}. For ${t.claim.objective} it says, ` +
            `at ${quoted}. Catalogued text: ${fspRevisionName(r)}. Which plan and amendment the permit relied on ` +
            `is the plan’s records.`,
        })
      }
    }
  }
  return out
}
