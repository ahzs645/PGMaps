import { FigureMenu } from '@/components/FigureMenu'
import { profilePlotFigure } from '@/lib/plotExport'
import type { Scrub } from '@/components/map/useTrailCursor'
import { useRef } from 'react'
import { ArrowRightLeft, ChevronLeft, ChevronRight, Info } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Select, SelectTrigger, SelectContent, SelectItem } from '@/components/ui/select'
import type { TrailChooser } from '@/lib/mapApps/miniMapSelection'
import { terrainInfoFor } from '@/lib/mapApps/trailTerrain'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { LocalWeather } from '@/components/weather/LocalWeather'
import { TrailProfile } from '@/components/map/TrailProfile'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { trailSummary, type TrailRecord } from '@/lib/mapApps/trailDetails'
import { estimates } from '@/lib/mapApps/trailRatings'
import { DisclosureCard } from '@/components/ui/disclosure'
import { useTheme } from '@/lib/theme/ThemeProvider'

function TrailValue({ value, color }: { value: string; color?: string }) {
  return (
    <dd className="flex min-w-0 items-center justify-center gap-1.5">
      {color && <span aria-hidden className="size-3 shrink-0 rounded-full border" style={{ backgroundColor: color }} />}
      <span className="min-w-0">{value}</span>
    </dd>
  )
}

function TrailTitle({ name, chooser }: { name: string; chooser: TrailChooser }) {
  const { index, position, names, select } = chooser
  return (
    <div className="flex items-center gap-1">
      <Button
        variant="ghost"
        size="icon"
        className="shrink-0"
        aria-label="Previous trail"
        onClick={() => select(index - 1)}
      >
        <ChevronLeft />
      </Button>
      <Select value={String(index)} onValueChange={(value) => select(Number(value))}>
        <SelectTrigger
          aria-label={name + ', ' + position + ', choose trail'}
          className="h-auto min-w-0 flex-1 justify-center gap-1 border-0 px-1 py-1 shadow-none hover:bg-muted"
        >
          <div className="min-w-0 text-center" aria-live="polite">
            <div className="text-base font-semibold whitespace-normal break-words">{name}</div>
            <div className="text-xs text-muted-foreground tabular-nums">{position}</div>
          </div>
        </SelectTrigger>
        <SelectContent className="z-[1300] max-w-[min(21rem,90vw)]" align="center">
          {names.map((label, i) => (
            <SelectItem key={i} value={String(i)} className="min-h-10 break-words">
              {label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Button
        variant="ghost"
        size="icon"
        className="shrink-0"
        aria-label="Next trail"
        onClick={() => select(index + 1)}
      >
        <ChevronRight />
      </Button>
    </div>
  )
}

export function TrailSheet({
  row,
  close,
  estimating,
  chooser,
  routeKey,
  reversed,
  reverse,
  onScrub,
}: {
  onScrub: Scrub
  estimating: boolean
  row: TrailRecord
  close(): void
  chooser?: TrailChooser
  routeKey: string
  reversed: boolean
  reverse(): void
}) {
  const { resolvedTheme } = useTheme()
  const title = useRef<HTMLHeadingElement>(null)
  const { trail } = row
  const terrainInfo = terrainInfoFor(trail)
  const { length, stats, place, facts, others, profile, canReverse, profileColor } = trailSummary(row, reversed)
  const subtitle = place || (trail.estimated ? 'Estimated terrain' : '')
  return (
    <Dialog
      open
      modal={false}
      onOpenChange={(open) => {
        if (!open) close()
      }}
    >
      <DialogContent
        variant="sheet"
        sheetWide="end"
        elevated
        onInteractOutside={(event) => {
          // Let the map decide whether to replace, cycle or clear the active hit.
          if (event.target instanceof Element && event.target.closest('.maplibregl-canvas-container'))
            event.preventDefault()
        }}
        // Keep a crossing at the map centre tappable above a phone's bottom sheet.
        className={
          chooser
            ? 'max-h-[40dvh] workspace-sm:max-h-none'
            : profile
              ? 'max-h-[45dvh] workspace-sm:max-h-none'
              : 'max-h-[76dvh] workspace-sm:max-h-none'
        }
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          title.current?.focus({ preventScroll: true })
        }}
      >
        <div className="border-b px-4 py-3 pr-10">
          <DialogTitle
            ref={title}
            tabIndex={-1}
            className={chooser ? 'sr-only' : 'break-words text-xl font-semibold outline-none'}
          >
            {row.name}
          </DialogTitle>
          {chooser && <TrailTitle name={row.name} chooser={chooser} />}
          <div className="flex items-center justify-between gap-2">
            <DialogDescription className={subtitle ? 'min-w-0 break-words' : 'sr-only'}>
              {subtitle || 'Trail details'}
            </DialogDescription>
            {trail.estimated && (
              <Popover>
                <PopoverTrigger asChild>
                  <Button size="icon" variant="ghost" aria-label={terrainInfo.label}>
                    <Info className="size-4" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent
                  aria-label={terrainInfo.label}
                  className="z-[1300] max-w-[min(17rem,90vw)] space-y-2 text-sm"
                >
                  <p>{terrainInfo.description}</p>
                  {terrainInfo.links.map((link) => (
                    <a
                      key={link.url}
                      href={link.url}
                      className="block font-medium underline"
                      target="_blank"
                      rel="noreferrer"
                    >
                      {link.title}
                    </a>
                  ))}
                </PopoverContent>
              </Popover>
            )}
            {canReverse && (
              <Button
                size="sm"
                variant="ghost"
                aria-pressed={reversed}
                aria-label="Reverse profile"
                title="Swap the profile start and end"
                className="ml-auto shrink-0 text-xs"
                onClick={reverse}
              >
                <ArrowRightLeft className="size-4" />
                {reversed ? 'Reversed' : 'Reverse'}
              </Button>
            )}
          </div>
        </div>
        <div
          key={routeKey}
          className="min-h-0 space-y-3 overflow-y-auto break-words px-4 pt-3 pb-[calc(1.5rem+env(safe-area-inset-bottom))] text-sm"
        >
          {stats.length > 0 && (
            <dl className="flex flex-wrap justify-evenly gap-2 rounded-xl border p-2 text-center tabular-nums">
              {stats.map(([label, value, color]) => (
                <div key={label} className="flex min-w-0 flex-col-reverse font-semibold">
                  <dt className="text-xs font-normal text-muted-foreground">{label}</dt>
                  <TrailValue value={value} color={color} />
                </div>
              ))}
            </dl>
          )}
          {profile && length > 0 && (
            <>
              <FigureMenu
                build={() => {
                  const points = profile.map((y, i) => ({ x: (length * i) / Math.max(profile.length - 1, 1), y }))
                  const unit = trail.relative ? 'Relative height' : 'm'
                  return profilePlotFigure('Elevation profile', 'Height', points, {
                    unit,
                    color: profileColor,
                    grades: !trail.relative,
                    ends: true,
                  })
                }}
              >
                <TrailProfile
                  key={String(reversed)}
                  samples={profile}
                  onScrub={onScrub}
                  color={profileColor}
                  distance={length}
                  relative={trail.relative}
                  dark={resolvedTheme === 'dark'}
                />
              </FigureMenu>
            </>
          )}
          {facts.length > 0 && (
            <dl className="divide-y">
              {facts.map(([label, value, color]) => (
                <div className="flex items-center justify-between gap-3 py-2 text-right font-medium" key={label}>
                  <dt className="shrink-0 font-normal text-muted-foreground">{label}</dt>
                  <TrailValue value={value} color={color} />
                </div>
              ))}
            </dl>
          )}
          {others.length > 0 && (
            <DisclosureCard
              title="Other ratings"
              summary={others.length + ' more'}
              help={estimates.map(({ id, label, note, link }) => (
                <span key={id} className="mb-2 block">
                  <strong>{label}.</strong> {note}{' '}
                  <a href={link.url} className="underline" target="_blank" rel="noreferrer">
                    {link.title}
                  </a>
                </span>
              ))}
            >
              <dl className="divide-y">
                {others.map(([label, value, color]) => (
                  <div className="flex items-center justify-between gap-3 py-2 text-right font-medium" key={label}>
                    <dt className="shrink-0 font-normal text-muted-foreground">{label}</dt>
                    <TrailValue value={value} color={color} />
                  </div>
                ))}
              </dl>
            </DisclosureCard>
          )}
          {estimating && (
            <p role="status" className="text-xs text-muted-foreground">
              Estimating elevation…
            </p>
          )}
          <LocalWeather at={trail.at} location={row.region} />
          {trail.description && <p className="leading-relaxed">{trail.description}</p>}
          {trail.report && (
            <section className="rounded-lg border p-3">
              <h3 className="mb-1 font-semibold">Historical report</h3>
              <p>{trail.report}</p>
            </section>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
