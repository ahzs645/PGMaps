import { useEffect, useState } from 'react'
import { Map as MapIcon, ZoomIn } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DialogShell } from '@/components/ui/dialog-shell'
import { InlineAlert } from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { ExternalLink, TextButton } from '@/components/ui/text-button'

// NWS radiofax products are fixed valid-hour slots. Each URL rolls over independently.
const charts = {
  'East Pacific': {
    index: 'https://www.weather.gov/marine/hawaii',
    '00 UTC': { '24': 'PYFE79', '48': 'PYFI81', '72': 'PYFK83' },
    '12 UTC': { '24': 'PYFE80', '48': 'PYFI82', '72': 'PYFK84' },
  },
  Atlantic: {
    index: 'https://www.weather.gov/marine/gulf',
    '00 UTC': { '24': 'PYEE79', '48': 'PYEI81', '72': 'PYEK83' },
    '12 UTC': { '24': 'PYEE80', '48': 'PYEI82', '72': 'PYEK84' },
  },
}

// Remount for each product and manual retry, isolating late events from the last image.
function ForecastImage({ url, label, retry }: { url: string; label: string; retry: () => void }) {
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [zoom, setZoom] = useState<'fit' | 'actual'>('fit')
  useEffect(() => {
    if (status !== 'loading') return
    const timer = setTimeout(() => setStatus('error'), 20_000)
    return () => clearTimeout(timer)
  }, [status])

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SegmentedControl
          size="sm"
          label="Chart zoom"
          value={zoom}
          onChange={setZoom}
          fullWidth={false}
          options={[
            { value: 'fit', label: 'Fit chart' },
            { value: 'actual', label: 'Actual size', icon: ZoomIn },
          ]}
        />
        <ExternalLink href={url}>Open original GIF</ExternalLink>
      </div>
      {status === 'error' ? (
        <InlineAlert tone="error">
          NOAA chart unavailable. <TextButton onClick={retry}>Try again</TextButton>
        </InlineAlert>
      ) : (
        <div
          role="region"
          aria-label={label}
          tabIndex={zoom === 'actual' ? 0 : undefined}
          className="h-[45dvh] min-h-56 overflow-auto rounded-lg border border-border focus-visible:ring-2 focus-visible:ring-ring workspace-sm:h-auto workspace-sm:flex-1"
        >
          {status === 'loading' && <InlineAlert loading>Loading NOAA chart…</InlineAlert>}
          <img
            src={url}
            alt={label}
            referrerPolicy="no-referrer"
            hidden={status !== 'ready'}
            className={zoom === 'fit' ? 'h-full w-full object-contain' : 'mx-auto h-auto w-auto max-w-none'}
            onLoad={() => setStatus('ready')}
            onError={() => setStatus('error')}
          />
        </div>
      )}
    </>
  )
}

export function TropicalCharts() {
  const [dialog, setDialog] = useState<{ container: HTMLElement | null }>()
  const [basin, setBasin] = useState<keyof typeof charts>('East Pacific')
  const [lead, setLead] = useState<'24' | '48' | '72'>('24')
  const [hour, setHour] = useState<'00 UTC' | '12 UTC'>('12 UTC')
  const [attempt, setAttempt] = useState(0)
  const code = charts[basin][hour][lead]
  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="w-full"
        aria-haspopup="dialog"
        onClick={(event) => setDialog({ container: event.currentTarget.closest<HTMLElement>('.weather-studio') })}
      >
        <MapIcon aria-hidden /> NHC marine charts
      </Button>
      {dialog && (
        <DialogShell
          title="Tropical surface forecasts"
          subtitle="Choose a basin, forecast lead and valid hour. Check the printed ISSUED and VALID times on each chart. Updates are independent of the map clock."
          theme="dark"
          size="xl"
          className="h-[92dvh]"
          bodyClassName="flex flex-col gap-3 text-xs text-muted-foreground"
          portalContainer={dialog.container}
          onClose={() => setDialog(undefined)}
        >
          <div className="grid gap-2 md:grid-cols-3">
            <SegmentedControl
              label="Forecast basin"
              value={basin}
              onChange={setBasin}
              options={[
                { value: 'East Pacific', label: 'East Pacific' },
                { value: 'Atlantic', label: 'Atlantic' },
              ]}
            />
            <SegmentedControl
              label="Forecast lead"
              value={lead}
              onChange={setLead}
              options={[
                { value: '24', label: '+24 h' },
                { value: '48', label: '+48 h' },
                { value: '72', label: '+72 h' },
              ]}
            />
            <SegmentedControl
              label="Valid hour"
              value={hour}
              onChange={setHour}
              options={[
                { value: '00 UTC', label: '00 UTC' },
                { value: '12 UTC', label: '12 UTC' },
              ]}
            />
          </div>
          <ForecastImage
            key={code + attempt}
            url={`https://tgftp.nws.noaa.gov/fax/${code}.gif`}
            label={`NHC ${basin} ${lead}-hour surface forecast, ${hour} valid hour, ${code}`}
            retry={() => setAttempt((previous) => previous + 1)}
          />
          <div className="space-y-1">
            {basin === 'East Pacific' && (
              <p>
                Look for the hatched band labelled ITCZ where the forecast shows the Intertropical Convergence Zone.
              </p>
            )}
            <p>
              NOAA / NWS · National Hurricane Center · Tropical Analysis and Forecast Branch ·{' '}
              <ExternalLink href={charts[basin].index}>NWS chart directory</ExternalLink>
            </p>
          </div>
        </DialogShell>
      )}
    </>
  )
}
