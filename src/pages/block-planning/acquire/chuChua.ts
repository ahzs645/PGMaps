import type { GroundRead } from '@/lib/legal/ground/groundRecord'
import type { FspUnit } from '@/lib/legal/ground/fspUnits'

// A source-specific screen, not a rule or an exception granted by PGMaps. The A-12 block list
// identifies project context; it does not establish the footprint of the fuel treatment.
export const CHU_CHUA_SOURCE =
  'https://tolkowoodlands.com/wp-content/uploads/2026/04/Tolko_SIW_FSP_684_Amend_14_Approved.pdf'
const BLOCKS = new Set(['HD1056', 'HD1097', 'HD1021', 'HD1023', 'HD1107', 'HB1022', 'HB1011', 'HB1274'])
const VLI_IDS = new Set(['134423', '134610'])
const VLI_ID = 'VLI polygon ID'

export function chuChuaEvidence(
  licence: string | undefined,
  blockName: string,
  units: readonly FspUnit[] | null,
  ground: GroundRead | undefined,
) {
  if (licence?.trim().toUpperCase() !== 'A18686' || !BLOCKS.has(blockName.trim().toUpperCase())) return undefined
  if (!units?.some((u) => u.fspId === '684' && u.fduId === '22198' && (u.overlapHa ?? 0) > 0 && !u.sliver)) {
    return { status: 'unconfirmed-unit' } as const
  }
  const vqo = ground?.instruments.find((i) => i.instrument === 'visual-quality-objective')
  if (vqo?.status !== 'read') return { status: 'unread' } as const
  const rows = vqo.features.map((f) => ({
    id: f.identifiers.find((i) => i.label === VLI_ID)?.value,
    sharePercent: f.sharePercent,
  }))
  const overlaps = rows.flatMap(({ id, sharePercent }) =>
    id && VLI_IDS.has(id) && sharePercent > 0 ? [{ id, sharePercent }] : [],
  )
  if (overlaps.length) return { status: 'overlap', overlaps } as const
  // Older saved reads don't have the stable polygon ID. A displayed polygon number is not that ID.
  // The ground screen records tiny contacts separately, without the stable ID: don't call those zero.
  if (rows.some((r) => !r.id) || vqo.slivers?.length) return { status: 'unread' } as const
  return { status: 'no-overlap' } as const
}
