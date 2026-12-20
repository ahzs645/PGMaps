/**
 * The offline areas, one row each, inside the storage dialog's **Offline map packs** entry
 * (docs/offline-packs.md, **The web**): name, size, the state of its forecasts, and Remove. The
 * entry's own Clear removes them all. Kept light: the navbar imports the dialog, so this reads the
 * records and removes a pack through `packIndex.ts` only. A download of that pack running in this or
 * another tab cannot put it back: its saves go through `updatePack`, which writes only while the record
 * is there, and it stops on the removal's broadcast.
 */
import { useEffect, useState } from 'react'
import { ConfirmRemoveButton } from '@/components/ui/confirm-remove'
import { formatBytes } from '@/lib/format'
import { resourceFreshness } from '@/lib/offlinePacks/expiry'
import { readPacks, removePack } from '@/lib/offlinePacks/web/packIndex'
import type { WebPackRecord } from '@/lib/offlinePacks/webPacks'

function stateText(record: WebPackRecord, now: Date) {
  if (record.state === 'partial') return 'Not finished'
  const parts: string[] = []
  for (const r of record.pack.resources) {
    const freshness = resourceFreshness(r, now)
    if (r.source === 'avalanche' && freshness === 'expired') parts.push('avalanche forecast expired')
    if (r.source === 'weather' && freshness === 'stale') parts.push('old weather forecast')
    if (r.source === 'weather' && freshness === 'expired') parts.push('weather forecast ended')
  }
  return parts.length ? parts.join(', ').replace(/^./, (c) => c.toUpperCase()) : 'Terrain kept'
}

/** `version` changes when the dialog measures again; `onChange` after a pack is removed. */
export function StorageOfflinePacks({ version, onChange }: { version: unknown; onChange: () => void }) {
  const [records, setRecords] = useState<WebPackRecord[] | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    readPacks().then(
      (list) => alive && setRecords(list),
      () => alive && setRecords([]),
    )
    return () => {
      alive = false
    }
  }, [version])
  if (!records?.length) return null
  const now = new Date()
  return (
    <ul
      className="mt-2 space-y-1 border-l-2 border-border pl-2.5"
      aria-label="Offline areas"
      data-testid="storage-offline-packs"
    >
      {records.map((record) => (
        <li key={record.pack.id} className="flex items-center gap-2 text-xs">
          <div className="min-w-0 flex-1">
            <p className="truncate font-medium">{record.pack.name}</p>
            <p className="text-muted-foreground">{stateText(record, now)}</p>
          </div>
          <span className="shrink-0 tabular-nums text-muted-foreground">{formatBytes(record.bytes)}</span>
          <ConfirmRemoveButton
            label={`Remove ${record.pack.name}`}
            question="Remove this offline area?"
            detail="Its tiles and forecasts are deleted from this browser. Tiles another area also holds stay."
            disabled={busy !== null}
            onConfirm={() => {
              setBusy(record.pack.id)
              void removePack(record.pack.id)
                .catch(() => undefined)
                .then(() => {
                  setBusy(null)
                  onChange()
                })
            }}
          />
        </li>
      ))}
    </ul>
  )
}
