import { Box, Satellite } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { InlineAlert } from '@/components/ui/map-panels'
import { dateLabel } from './time'
import type { StudioLayers } from './useStudioLayers'

type Props = { layers: StudioLayers }

/** A full 3D field is much larger than one map level. A user action loads
 * one exact valid time. Moving the timeline never starts another transfer. */
export function ProfileDownload({ layers, onOpen }: Props & { onOpen?: () => void }) {
  const { gfsProfile: profile } = layers
  if (profile.time == null) return null
  if (profile.reason) return <InlineAlert tone="warning">{profile.reason}</InlineAlert>
  const current = profile.data
  return (
    <div className="ws-profile-download space-y-2 text-xs">
      <div className="ws-profile-summary space-y-2">
        {profile.error && <InlineAlert tone="error">{profile.error}</InlineAlert>}
        {profile.loading && <InlineAlert loading>Reading NOAA forecast levels…</InlineAlert>}
        <p className="font-medium">Humidity and wind · {dateLabel(profile.time, 'utc', 'short')} UTC</p>
        {current ? (
          <p className="text-muted-foreground leading-4">
            Loaded {current.levels.length} pressure levels. Select a point on the map to inspect the profile.
          </p>
        ) : (
          <p className="text-muted-foreground leading-4">
            Nine pressure levels from 975 to 250 hPa. About 12 MiB for this time only. Move the timeline to choose
            another time.
          </p>
        )}
      </div>
      <Button
        size="sm"
        variant={profile.loading ? 'outline' : 'secondary'}
        className="w-full"
        onClick={() => {
          if (profile.loading) return profile.cancel()
          if (!current) void profile.load()
          onOpen?.()
        }}
      >
        {!profile.loading && <Box size={15} />}
        {profile.loading
          ? 'Cancel profile download'
          : current
            ? 'Explore humidity in 3D'
            : profile.error
              ? 'Retry 3D humidity'
              : 'Load 3D humidity'}
      </Button>
    </div>
  )
}

export function ProfilePrompt({ layers }: Props) {
  return (
    <div className="ws-profile-prompt absolute inset-x-4 top-28 bottom-3 flex items-center justify-center">
      <div className="ws-profile-card max-h-full max-w-xs overflow-y-auto rounded-lg border bg-[var(--ws-panel)] p-4 text-left shadow-md">
        <ProfileDownload layers={layers} />
      </div>
    </div>
  )
}

export function RecentTopsDownload({ layers, playing, onShow }: Props & { playing: boolean; onShow: () => void }) {
  const { recentTops: tops } = layers
  if (!layers.radar.volume || tops.data) return null
  if (!tops.request)
    return (
      <p className="text-[11px] text-muted-foreground">
        No matching GOES cloud-top scan can be requested for this radar.
      </p>
    )
  const { site, time } = tops.request
  return (
    <div className="space-y-2">
      <p className="text-[11px] leading-4 text-muted-foreground">
        {site} · {dateLabel(time, 'utc', 'short')} UTC. Check whether the satellite scan overlaps the first radar
        reading. About 2 MB for this scan only.
      </p>
      {tops.error && <InlineAlert tone="warning">{tops.error}</InlineAlert>}
      {tops.loading && <InlineAlert loading>Reading {site} cloud tops…</InlineAlert>}
      <Button
        size="sm"
        variant="secondary"
        className="w-full"
        disabled={playing && !tops.loading}
        onClick={
          tops.loading
            ? tops.cancel
            : () => {
                onShow()
                void tops.load()
              }
        }
      >
        {!tops.loading && <Satellite size={14} />}
        {tops.loading
          ? 'Cancel satellite download'
          : playing
            ? 'Pause to pair a scan'
            : tops.error
              ? 'Retry GOES tops'
              : 'Load GOES tops'}
      </Button>
    </div>
  )
}
