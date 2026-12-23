import { useEffect, useState } from 'react'
import { DisclosureCard } from '@/components/ui/disclosure'
import { withBase } from '@/lib/dataUrl'
import { formatNumber } from '@/lib/format'
import { INDIGENOUS_MANIFEST_DATA, unresolvedDataGaps } from '../data'
import type { IndigenousManifest, IndigenousManifestSource } from '../types'
import { ReferenceList, type ReferenceItem } from './ReferenceList'

const toItem = (source: IndigenousManifestSource): ReferenceItem => ({
  name: source.title,
  url: withBase(source.sourceUrl ?? source.url ?? source.output ?? INDIGENOUS_MANIFEST_DATA),
  status: `${source.access ?? 'manual'}${source.featureCount ? ` · ${formatNumber(source.featureCount)} features` : ''}`,
  caveat: source.caveat,
})

/** Where each dataset comes from, and what is still missing. The manifest loads when the card first opens. */
export function DataProvenancePanel() {
  const [open, setOpen] = useState(false)
  const [manifest, setManifest] = useState<IndigenousManifest | null>(null)
  useEffect(() => {
    if (!open || manifest) return
    const controller = new AbortController()
    fetch(INDIGENOUS_MANIFEST_DATA, { signal: controller.signal })
      .then((response) => (response.ok ? response.json() : null))
      .then(setManifest)
      .catch(() => undefined)
    return () => controller.abort()
  }, [open, manifest])
  return (
    <DisclosureCard title="Where the data comes from" open={open} onOpenChange={setOpen}>
      <ReferenceList
        title="Datasets in this page"
        items={(manifest?.automated ?? []).map(toItem)}
        empty="The dataset list has not loaded."
      />
      {Boolean(manifest?.manual?.length) && (
        <ReferenceList title="Reference only" items={manifest!.manual!.map(toItem)} />
      )}
      <ReferenceList
        title="Not covered yet"
        items={unresolvedDataGaps.map((gap) => ({ ...gap, caveat: gap.limitation }))}
      />
    </DisclosureCard>
  )
}
