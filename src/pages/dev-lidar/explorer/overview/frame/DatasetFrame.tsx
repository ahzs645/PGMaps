import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode, type UIEvent } from 'react'
import { Info, PanelLeftClose, PanelLeftOpen, SlidersHorizontal, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ResizableSplit, type ResizablePane } from '@/components/ui/resizable-split'
import { TabBar } from '@/components/ui/tab-bar'

export type DatasetPanel = 'details' | 'style'
export type DatasetMode = DatasetPanel | null

export interface DatasetFrameProps {
  mobile: boolean
  narrowLandscape?: boolean
  mode: DatasetMode
  onMode: (mode: DatasetMode) => void
  details: ReactNode
  stylePanel: ReactNode
  toolbar?: ReactNode
  children: ReactNode
}

const desktopTabs = [
  { value: 'details', label: 'Details', icon: Info },
  { value: 'style', label: 'Style', icon: SlidersHorizontal },
] as const
const phoneTabs = [
  { value: 'viewer', label: 'Viewer' },
  { value: 'details', label: 'Details' },
] as const

const INITIAL_WIDTH = 330
const DIVIDER = 12 // ResizableSplit reserves this space outside the two panes.
const scroll =
  'min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-teal-600'

// Opening the viewer alone should not build point distributions or a location thumbnail.
// Keep the tab target in the DOM and retain its controls and drafts after the first visit.
function PanelContent({ visible, children }: { visible: boolean; children: ReactNode }) {
  const [visited, setVisited] = useState(visible)
  if (visible && !visited) setVisited(true)
  return visited ? children : null
}

// Moving a keyed pane in the DOM can reset its scroll position even when React keeps it mounted.
function usePanelScroll(mobile: boolean, visible: boolean) {
  const ref = useRef<HTMLDivElement>(null)
  // A survey can own a nested scroller above a fixed footer. Replacing it starts a fresh offset.
  const offsets = useRef(new WeakMap<HTMLElement, number>())
  useLayoutEffect(() => {
    if (!visible || !ref.current) return
    const scroller = ref.current.querySelector<HTMLElement>('[data-map-sidebar-scroll]') ?? ref.current
    scroller.scrollTop = offsets.current.get(scroller) ?? 0
  }, [mobile, visible])
  const onScrollCapture = (event: UIEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement
    if (visible && (target === ref.current || target.hasAttribute('data-map-sidebar-scroll')))
      offsets.current.set(target, target.scrollTop)
  }
  return { ref, onScrollCapture }
}

/** One keyed pane per slot keeps the scene and form drafts across breakpoints. */
export function DatasetFrame({
  mobile,
  narrowLandscape,
  mode,
  onMode,
  details,
  stylePanel,
  toolbar,
  children,
}: DatasetFrameProps) {
  const id = useId()
  const frame = useRef<HTMLDivElement>(null)
  const last = useRef<DatasetPanel>('details')
  // ResizableSplit reads defaults on a layout change. Wait for that layout's
  // measurement so a narrow phone width never seeds desktop pane proportions.
  const [measurement, setMeasurement] = useState({ mobile, width: 0 })
  const width = measurement.mobile === mobile ? measurement.width : 0
  const detailsScroll = usePanelScroll(mobile, mode === 'details')
  const styleScroll = usePanelScroll(mobile, mode === 'style')
  useEffect(() => {
    if (!mobile && mode) last.current = mode
  }, [mobile, mode])
  useLayoutEffect(() => {
    if (!frame.current) return
    const observer = new ResizeObserver(([entry]) =>
      setMeasurement({ mobile, width: Math.round(entry.contentRect.width) }),
    )
    observer.observe(frame.current)
    return () => observer.disconnect()
  }, [mobile])

  // A scene command can also open Style. Give keyboard focus a visible target
  // when the full-width panel takes the place of that command.
  useLayoutEffect(() => {
    if (narrowLandscape && mode)
      frame.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus({ preventScroll: true })
  }, [narrowLandscape, mode])

  const reveal = (next: DatasetMode) => {
    onMode(next)
    if (narrowLandscape && next) return
    requestAnimationFrame(() => {
      const selector = !mobile && !next ? '[data-open-panel]' : '[role="tab"][aria-selected="true"]'
      frame.current?.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true })
    })
  }
  const sidebar: ResizablePane = {
    id: id + '-sidebar',
    label: mobile ? 'style' : 'dataset panel',
    hidden: mode === null,
    className: mobile
      ? 'min-h-[min(144px,39%)] overflow-hidden'
      : narrowLandscape
        ? 'overflow-hidden'
        : 'min-w-[268px] max-w-[min(520px,calc(100%-332px))] overflow-hidden border-r',
    size: mobile ? 46 : INITIAL_WIDTH,
    min: mobile ? 144 : 268,
    max: mobile ? undefined : 520,
    content: (
      <aside
        id={id + '-sidebar'}
        aria-label="Dataset panel"
        className="flex min-h-0 flex-1 flex-col bg-background"
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || event.defaultPrevented) return
          const target = event.target as HTMLElement
          if (event.currentTarget.contains(target) && !target.closest('input, select, textarea, [contenteditable]'))
            reveal(null)
        }}
      >
        {!mobile ? (
          <div className="flex shrink-0 items-center gap-1.5 border-b p-2">
            <TabBar<DatasetPanel>
              label="Dataset panel"
              idPrefix={id}
              options={desktopTabs}
              value={mode ?? 'details'}
              onChange={onMode}
              className="flex-1"
              activeClassName="text-teal-800 dark:text-teal-200"
              stretch
            />
            <Button
              variant="ghost"
              size="icon-field"
              touchSize="default"
              className="shrink-0 text-muted-foreground"
              aria-label="Hide dataset panel"
              title="Hide dataset panel"
              onClick={() => reveal(null)}
            >
              {narrowLandscape ? <X /> : <PanelLeftClose />}
            </Button>
          </div>
        ) : mode === 'style' ? (
          <div className="flex shrink-0 items-center justify-between border-b px-3 text-xs font-semibold">
            <h2 className="flex items-center gap-2">
              <SlidersHorizontal className="size-4" />
              Style
            </h2>
            <Button variant="ghost" size="icon" aria-label="Close style" onClick={() => reveal(null)}>
              <X />
            </Button>
          </div>
        ) : null}
        <div
          {...detailsScroll}
          id={id + '-panel-details'}
          role="tabpanel"
          aria-labelledby={id + '-tab-details'}
          hidden={mode !== 'details'}
          className={scroll}
          tabIndex={0}
        >
          <PanelContent visible={mode === 'details'}>{details}</PanelContent>
        </div>
        <div
          {...styleScroll}
          id={id + '-panel-style'}
          role={mobile ? 'region' : 'tabpanel'}
          aria-label={mobile ? 'Style' : undefined}
          aria-labelledby={mobile ? undefined : id + '-tab-style'}
          hidden={mode !== 'style'}
          className={scroll}
          tabIndex={0}
        >
          <PanelContent visible={mode === 'style'}>{stylePanel}</PanelContent>
        </div>
      </aside>
    ),
  }
  const viewer: ResizablePane = {
    id: id + '-viewer',
    label: 'viewer',
    hidden: narrowLandscape ? !!mode : mobile && mode === 'details',
    size: mobile ? 54 : Math.max(1, (width || 1280) - DIVIDER - INITIAL_WIDTH),
    min: mobile ? 220 : 320,
    // Take up space left by the 520 px panel cap and 12 px divider on wider screens.
    className: mobile ? 'min-h-[min(220px,50%)]' : 'min-w-[max(320px,calc(100%-532px))]',
    content: (
      <div
        id={id + '-panel-viewer'}
        role={mobile ? 'tabpanel' : undefined}
        aria-labelledby={mobile ? id + '-tab-viewer' : undefined}
        className="lidar-visualization relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-lg"
      >
        <div className="flex shrink-0">
          {!mobile && mode === null && (
            <div className="flex shrink-0 items-center border-b pl-1">
              <Button
                data-open-panel=""
                aria-label="Show dataset panel"
                aria-controls={id + '-sidebar'}
                title="Show dataset panel"
                size="icon-field"
                variant="outline"
                touchSize="default"
                onClick={() => reveal(last.current)}
              >
                <PanelLeftOpen />
              </Button>
            </div>
          )}
          <div className="min-w-0 flex-1">{toolbar}</div>
        </div>
        {children}
      </div>
    ),
  }

  return (
    <div
      ref={frame}
      className={mobile ? 'flex min-h-0 flex-1 flex-col gap-2 p-2' : 'flex min-h-0 flex-1 flex-col py-2 pr-2'}
    >
      {mobile && (
        <TabBar
          label="Dataset view"
          idPrefix={id}
          value={mode === 'details' ? 'details' : 'viewer'}
          options={phoneTabs}
          onChange={(tab) => onMode(tab === 'details' ? 'details' : null)}
          className="shrink-0"
          stretch
        />
      )}
      <ResizableSplit
        direction={mobile ? 'column' : 'row'}
        splitQuery="(min-width: 0px)"
        storageKey={width ? (mobile ? 'lidar:style-height' : 'lidar:panel-width') : undefined}
        panes={mobile ? [viewer, sidebar] : [sidebar, viewer]}
        className="min-h-0 flex-1 [&>[role=separator]>span]:bg-slate-300 [&>[role=separator]:focus-visible>span]:bg-teal-600 [&>[role=separator]:hover>span]:bg-teal-600"
      />
    </div>
  )
}
