import { sizeLabel } from './area'
import type { Check } from './checkUpdates'
import type { Progress } from './transfer'

export function downloadStatus({ done, total, bytes, media }: Progress) {
  if (media && total)
    return {
      title: 'Saving story media…',
      detail: done + ' of ' + total + ' files checked · ' + sizeLabel(bytes),
      fraction: done / total,
    }
  if (!total)
    return { title: 'Saving offline…', detail: bytes ? sizeLabel(bytes) + ' · Finishing…' : 'Preparing files…' }
  if (done === total) return { title: 'Finishing download…', detail: sizeLabel(bytes) + ' · Saving map', fraction: 1 }
  return {
    title: 'Downloading basemap · ' + Math.floor((done * 100) / total) + '%',
    detail: done + ' of ' + total + ' tiles · ' + sizeLabel(bytes),
    fraction: done / total,
  }
}
export function checkSummary(checks: (Check | undefined)[]) {
  const updates = checks.filter((c) => c?.changed).length
  const unknown = checks.filter((c) => !c || c.failed || (!c.changed && c.label !== 'Checked versions match')).length
  const at = Math.max(...checks.map((c) => c?.at ?? 0))
  const time = at ? new Date(at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : ''
  return [
    time ? 'Checked ' + time : '',
    updates ? updates + (updates === 1 ? ' update' : ' updates') : !unknown ? 'No changes' : '',
    unknown ? unknown + ' unverified' : '',
  ]
    .filter(Boolean)
    .join(' · ')
}
