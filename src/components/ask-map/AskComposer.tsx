import { useLayoutEffect, useRef } from 'react'
import { ArrowUp, Construction, Flame, Snowflake, Square, X, type LucideIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { LAYERS } from '@/lib/askMap/sources'
import type { LayerId } from '@/lib/askMap/types'

const LAYER_ICONS: Record<LayerId, LucideIcon> = { construction: Construction, conditions: Snowflake, fires: Flame }

export interface AskComposerProps {
  value: string
  onChange: (value: string) => void
  onSend: () => void
  running: boolean
  onStop: () => void
  layers: readonly LayerId[]
  onHideLayer: (layer: LayerId) => void
}

/** The box a question is typed in, with the layers that are on, and Stop while an answer is on its way. */
export function AskComposer({ value, onChange, onSend, running, onStop, layers, onHideLayer }: AskComposerProps) {
  const field = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    const area = field.current
    if (!area) return
    area.style.height = 'auto'
    area.style.height = `${Math.min(area.scrollHeight, 120)}px`
  }, [value])
  return (
    <form
      className="ask-composer"
      data-running={running || undefined}
      onSubmit={(event) => {
        event.preventDefault()
        onSend()
      }}
    >
      <span className="ask-glint" aria-hidden="true" />
      <div className="ask-composer-row">
        <textarea
          ref={field}
          rows={1}
          value={value}
          placeholder="Ask about a route, parks, places…"
          aria-label="Ask the map"
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
            event.preventDefault()
            onSend()
          }}
        />
        <button type="submit" className="ask-send" aria-label="Send" disabled={!value.trim()}>
          <ArrowUp aria-hidden="true" />
        </button>
      </div>
      <div className="ask-composer-foot" data-open={running || layers.length > 0 || undefined}>
        <div>
          <span className="ask-layers">
            {layers.map((layer) => {
              const Icon = LAYER_ICONS[layer]
              return (
                <button
                  key={layer}
                  type="button"
                  className="ask-layer"
                  style={{ '--ask-colour': LAYERS[layer].colour } as React.CSSProperties}
                  title={`Turn off ${LAYERS[layer].label.toLowerCase()}`}
                  aria-label={`Turn off ${LAYERS[layer].label.toLowerCase()}`}
                  onClick={() => onHideLayer(layer)}
                >
                  <Icon aria-hidden="true" />
                  {layers.length === 1 && LAYERS[layer].label}
                  <X aria-hidden="true" className="ask-layer-x" />
                </button>
              )
            })}
            {layers.length > 1 && <span className="ask-layer-count">{layers.length}</span>}
          </span>
          {running && (
            <Button type="button" size="xs" variant="secondary" className="gap-1.5 rounded-full" onClick={onStop}>
              <Square className="size-2.5 fill-current" aria-hidden="true" />
              Stop
            </Button>
          )}
        </div>
      </div>
    </form>
  )
}
