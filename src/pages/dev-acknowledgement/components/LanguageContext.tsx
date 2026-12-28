import { useEffect, useState } from 'react'
import { DisclosureCard } from '@/components/ui/disclosure'
import { InlineAlert } from '@/components/ui/map-panels'
import { ExternalLink, TextButton } from '@/components/ui/text-button'
import { resolveFpccLanguagesAtPoint } from '../spatial'
import type { GeocodeResult } from '../types'

/** Optional language evidence cannot block or change Nation selection. */
export function LanguageContext({ result }: { result: GeocodeResult }) {
  const [open, setOpen] = useState(false)
  const [names, setNames] = useState<string[]>([])
  const [status, setStatus] = useState<'loading' | 'done' | 'error'>('loading')
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    if (!open) return
    let cancelled = false
    resolveFpccLanguagesAtPoint(result.latitude, result.longitude)
      .then((value) => {
        if (cancelled) return
        setNames(value)
        setStatus('done')
      })
      .catch(() => {
        if (!cancelled) setStatus('error')
      })
    return () => {
      cancelled = true
    }
  }, [open, result.latitude, result.longitude, retry])
  return (
    <DisclosureCard
      title="Local languages"
      open={open}
      onOpenChange={(next) => {
        if (next) setStatus('loading')
        setOpen(next)
      }}
    >
      {status === 'loading' ? (
        <InlineAlert loading>Reading language areas…</InlineAlert>
      ) : status === 'error' ? (
        <InlineAlert tone="warning">
          Language areas could not be read. Your Nation selections are unaffected.{' '}
          <TextButton
            onClick={() => {
              setStatus('loading')
              setRetry((value) => value + 1)
            }}
          >
            Try again
          </TextButton>
        </InlineAlert>
      ) : (
        <p role="status" className="text-sm">
          {names.join(', ') || 'No language area covers this point.'}
        </p>
      )}
      <p className="leading-5 text-muted-foreground">
        Language areas are context. They are never added to Nation selections.
      </p>
      <ExternalLink href="https://maps.fpcc.ca/">First Peoples’ Map of B.C.</ExternalLink>
    </DisclosureCard>
  )
}
