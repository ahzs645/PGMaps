/** The day in scenes: a card that says what is happening while the clock and the camera move to show it. */
import { useEffect, useRef } from 'react'
import type { Map as MapLibreMap } from 'maplibre-gl'
import { useReducedMotion } from '@pgmaps/geo-toolkit/ui/motion'
import { ChevronLeft, ChevronRight, RotateCcw, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { MapOverlay } from '@/components/ui/map-panels'
import { ShareBars } from '@/components/ui/share-bars'
import { useLanguage } from '../dev-trace/language'
import { SLOTS } from './model'
import type { Bounds, Scene } from './story'

/** Runs the clock through a scene once, and holds at its end. Under reduced motion it goes straight there. */
export function useSceneClock(
  scene: Scene | null,
  running: boolean,
  onSlot: (slot: number) => void,
  onEnd: () => void,
) {
  const reduced = useReducedMotion()
  const report = useRef({ onSlot, onEnd })
  useEffect(() => {
    report.current = { onSlot, onEnd }
  })
  useEffect(() => {
    if (!scene || !running) return
    let slot = reduced ? scene.to : scene.from
    report.current.onSlot(slot)
    const timer = setInterval(() => {
      if (slot >= scene.to) report.current.onEnd()
      else report.current.onSlot(++slot)
    }, scene.stepMs)
    return () => clearInterval(timer)
  }, [scene, running, reduced])
}

/** Takes the map to a scene, clear of the card and the timeline. */
export function useSceneCamera(map: MapLibreMap | null, scene: Scene | null, country: Bounds, isMobile: boolean) {
  const reduced = useReducedMotion()
  useEffect(() => {
    if (!map || !scene) return
    map.fitBounds(scene.bounds ?? country, {
      padding: isMobile
        ? { top: 275, bottom: 165, left: 16, right: 16 }
        : { top: 30, bottom: 165, left: 340, right: 70 },
      duration: reduced ? 0 : 1800,
      pitch: 0,
      bearing: 0,
    })
  }, [map, scene, country, isMobile, reduced])
}

export function DayStoryCard({
  scenes,
  index,
  slot,
  onIndex,
  onReplay,
  onClose,
}: {
  scenes: readonly Scene[]
  index: number
  slot: number
  onIndex: (index: number) => void
  onReplay: () => void
  onClose: () => void
}) {
  const words = useLanguage()
  const { t, num } = words
  const scene = scenes[index]
  const heading = useRef<HTMLHeadingElement>(null)
  // Each scene starts at its title, so a screen reader reads the new one.
  useEffect(() => heading.current?.focus({ preventScroll: true }), [scene])
  const { title, text } = scene.say(words)
  const most = Math.max(...scene.meters.flatMap(({ mw }) => Array.from({ length: SLOTS }, (_, at) => mw(at) || 0)))
  return (
    <MapOverlay position="top-left" clearChrome className="w-[calc(100%-1.5rem)] max-w-80 p-3">
      <section aria-label={t('The day in scenes', 'O dia em cenas')}>
        <div className="flex items-start justify-between gap-2">
          <h2 ref={heading} tabIndex={-1} className="text-sm font-semibold leading-5 outline-none">
            {title}
          </h2>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="-mr-1 -mt-1"
            aria-label={t('Close', 'Fechar')}
            onClick={onClose}
          >
            <X />
          </Button>
        </div>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">{text}</p>
        <ShareBars
          className="mt-2"
          aria-label={t('Power now', 'Potência agora')}
          max={most / 1000}
          labelWidth="6.5rem"
          formatValue={(value) => `${num(value, 1)} GW`}
          items={scene.meters.map(({ key, label, mw }) => ({
            key,
            label: label(words),
            values: [(mw(slot) || 0) / 1000],
          }))}
        />
        <p className="mt-2 text-2xs text-muted-foreground">
          <span className="max-sm:hidden">
            {t(
              'A line’s width is its MW, scheduled, not measured.',
              'A largura da linha é a potência programada, não medida.',
            )}{' '}
          </span>
          {scene.fuel &&
            !scene.lines.length &&
            t(
              'Plants brighten with the country’s output, not their own.',
              'O brilho das usinas segue a geração do país, não a de cada uma.',
            )}
        </p>
        <div className="mt-2 flex items-center gap-1">
          <span className="mr-auto text-xs tabular-nums text-muted-foreground">
            {index + 1} / {scenes.length}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={t('Play this scene again', 'Repetir a cena')}
            onClick={onReplay}
          >
            <RotateCcw />
          </Button>
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            aria-label={t('Previous scene', 'Cena anterior')}
            disabled={!index}
            onClick={() => onIndex(index - 1)}
          >
            <ChevronLeft />
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={() => (index === scenes.length - 1 ? onClose() : onIndex(index + 1))}
          >
            {index === scenes.length - 1 ? t('Explore the map', 'Explorar o mapa') : t('Next', 'Avançar')}
            <ChevronRight />
          </Button>
        </div>
      </section>
    </MapOverlay>
  )
}
