import { useState } from 'react'
import { compareCopy, revisionLabel, type ReviewImport } from '@/lib/mapApps/miniMapImport'

export function useImportReview<K extends number | string>(preferred?: string | number) {
  type Review = ReviewImport<K>
  const [pending, setPending] = useState<{
    incoming: Parameters<Review>[0]
    matches: Parameters<Review>[1]
    selected: number
    finish: (decision: Awaited<ReturnType<Review>>) => void
  }>()
  const review: Review = (incoming, matches, signal) =>
    new Promise((resolve, reject) => {
      function cancel() {
        setPending(undefined)
        reject(Error('Import cancelled.'))
      }
      if (signal.aborted) return cancel()
      signal.addEventListener('abort', cancel, { once: true })
      setPending({
        incoming,
        matches,
        selected: Math.max(
          0,
          matches.findIndex((item) => item.key === preferred),
        ),
        finish(decision) {
          signal.removeEventListener('abort', cancel)
          setPending(undefined)
          resolve(decision)
        },
      })
    })

  if (!pending) return { review }
  const { incoming, matches, selected, finish } = pending
  const match = matches[selected]
  const comparison = compareCopy(incoming, match)
  return {
    review,
    prompt: {
      ...comparison,
      incoming: incoming.title + ' · ' + revisionLabel(incoming),
      saved: matches.map(({ key, manifest }, index) => ({
        key,
        label:
          (matches.length > 1 ? 'Copy ' + (index + 1) + ' · ' : '') +
          manifest.title +
          ' · ' +
          revisionLabel(manifest) +
          (key === preferred ? ' · Default' : ''),
        selected: index === selected,
        select: () => setPending({ ...pending, selected: index }),
      })),
      identical: match.status === 'identical' || match.status === 'numbered',
      confirm: () => finish({ action: comparison.update ? 'update' : 'open', key: match.key }),
      keep: () => finish({ action: 'both' }),
    },
  }
}
