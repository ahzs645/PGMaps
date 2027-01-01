import { useEffect, type ComponentProps, type ReactNode } from 'react'
import { InfoTip } from '@/components/ui/info-tip'
import { MapToolPanel } from '@/components/ui/map-tool-panel'
import { MOBILE_MAP_SHEET_COLLAPSE_EVENT, MobileFeatureCard } from '@/components/ui/mobile-feature-card'
import { useIsMobile } from '@/hooks/useIsMobile'
import { cn } from '@/lib/utils'
import { useWorkspaceInteractions } from '@pgmaps/geo-toolkit/workspace/workspace-context'

type PanelProps = Omit<ComponentProps<typeof MapToolPanel>, 'compact' | 'title'>

export interface MapToolCardProps extends PanelProps {
  title: string
  onClose: () => void
  /** Where the panel floats on a desktop, e.g. `left-10 top-4 w-[22rem]`. */
  placeClassName?: string
  sheet: {
    /** The sheet's identity in the phone's stack; two tools that replace each other share one. */
    id: string
    /** Change for a new result: the sheet comes forward at its opening height. */
    key?: string | number
    /** What the sheet is called while it shows a result: this is all a folded sheet shows. */
    title?: string
    subtitle?: ReactNode
    /** Pixels it opens at, and pulled right up. */
    height: number
    fullHeight?: number
  }
}

/**
 * A map tool's card on either screen: `MapToolPanel` floating over the map on a desktop, and on a
 * phone a sheet from the bottom, in the same stack as the page's controls (`MobileFeatureCard`), to
 * pull up, fold down to its title or swap with the controls. Same props and content for both.
 *
 * The sheet stays while the map is moved or tapped, since the map is what the tool works on. Pair it
 * with `useClearOfSheets`, which moves the ground out from under it. Render it anywhere inside
 * `MapSectionLayout`, outside any positioned wrapper: `placeClassName` places the desktop panel.
 */
export function MapToolCard({ placeClassName, sheet, ...panel }: MapToolCardProps) {
  const isMobile = useIsMobile()
  if (isMobile) return <ToolSheet {...panel} sheet={sheet} />
  return (
    <div className={cn('pointer-events-none absolute z-10', placeClassName)}>
      <MapToolPanel {...panel} />
    </div>
  )
}

function ToolSheet({
  title,
  help,
  helpLabel,
  onClose,
  closeLabel,
  hint,
  status,
  statusTone,
  actions,
  children,
  sheet,
  ...props
}: Omit<MapToolCardProps, 'placeClassName'>) {
  const interactions = useWorkspaceInteractions()
  // A tool put down from the controls takes the sheet away without its closing slide, which is what
  // would otherwise settle the controls stacked behind it.
  useEffect(
    () => () => {
      interactions.dispatchEvent(new CustomEvent(MOBILE_MAP_SHEET_COLLAPSE_EVENT))
    },
    [interactions],
  )
  return (
    <MobileFeatureCard
      stackId={sheet.id}
      cardKey={sheet.key}
      title={sheet.title ?? title}
      subtitle={sheet.subtitle}
      initialVisibleHeight={sheet.height}
      height={Math.max(sheet.height, sheet.fullHeight ?? 0)}
      collapseOnMapInteraction={false}
      closeOnBlankMapClick={false}
      showDockAction={false}
      headerAction={
        help && (
          <InfoTip label={helpLabel ?? `About ${title}`} className="inline-flex size-11 items-center justify-center">
            {help}
          </InfoTip>
        )
      }
      closeLabel={closeLabel ?? 'Close'}
      onClose={onClose}
    >
      <section className="space-y-3 text-sm" aria-label={props['aria-label']} data-testid={props['data-testid']}>
        {hint && <p className="text-muted-foreground">{hint}</p>}
        {status && (
          <p
            role="status"
            aria-live="polite"
            className={statusTone === 'warning' ? 'text-amber-800 dark:text-amber-300' : undefined}
          >
            {status}
          </p>
        )}
        {children}
        {actions && <div className="flex flex-wrap items-center justify-end gap-2">{actions}</div>}
      </section>
    </MobileFeatureCard>
  )
}
